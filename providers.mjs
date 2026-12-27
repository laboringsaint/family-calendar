import { createDAVClient } from "tsdav";
import ICAL from "ical.js";

const timeout = () => AbortSignal.timeout(60000);
async function json(response) {
  if (!response.ok) throw Error("Google returned HTTP " + response.status);
  return response.json();
}
export async function google(client, refresh_token, request = fetch) {
  const { access_token } = await json(
    await request("https://oauth2.googleapis.com/token", {
      method: "POST",
      signal: timeout(),
      body: new URLSearchParams({
        client_id: client.client_id,
        client_secret: client.client_secret,
        refresh_token,
        grant_type: "refresh_token",
      }),
    }),
  );
  if (!access_token) throw Error("Missing Google access token");
  async function pages(path) {
    const url = new URL("https://www.googleapis.com/calendar/v3/" + path);
    const items = [];
    do {
      const page = await json(
        await request(url, {
          headers: { Authorization: "Bearer " + access_token },
          signal: timeout(),
        }),
      );
      if (!Array.isArray(page.items)) throw Error("Incomplete Google response");
      items.push(...page.items);
      if (!page.nextPageToken) return items;
      url.searchParams.set("pageToken", page.nextPageToken);
    } while (true);
  }
  const calendars = await pages("users/me/calendarList");
  return calendars.map((c) => ({
    id: c.id,
    name: c.summaryOverride || c.summary,
    zone: c.timeZone,
    load: async () =>
      googleEvents(
        await pages(
          "calendars/" +
            encodeURIComponent(c.id) +
            "/events?singleEvents=false&maxResults=2500",
        ),
        c.timeZone,
      ),
  }));
}

export function isIanaTimeZone(zone) {
  if (typeof zone !== "string" || !zone || /^[+-]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}
function validZone(zone) {
  if (!isIanaTimeZone(zone)) throw Error("Expected an IANA calendar zone");
  return zone;
}

export function appleTimeZone(remoteZone, configuredZone) {
  const zone = isIanaTimeZone(remoteZone) ? remoteZone : configuredZone;
  if (!isIanaTimeZone(zone)) throw Error("Expected an IANA calendar zone");
  return zone;
}
function local(instant, zone) {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return format.format(new Date(instant)).replace(" ", "T");
}
function googleTime(t, zone) {
  if (t.date) return t.date;
  if (!/(Z|[+-]\d\d:\d\d)$/.test(t.dateTime)) {
    if (t.timeZone !== zone) throw Error("Missing Google time offset");
    return t.dateTime.slice(0, 19);
  }
  return local(t.dateTime, zone);
}
function plusDay(date) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}
function interval(start, end, allDay) {
  // Both providers allow reminders with no duration.
  if (!end || start === end) {
    end = allDay
      ? plusDay(start)
      : new Date(Date.parse(start + "Z") + 60000).toISOString().slice(0, 19);
  }
  if (end <= start) throw Error("Interval cannot be represented in wall time");
  return { start, end };
}
function change(original, cancelled, values = {}) {
  return {
    original,
    cancelled: Number(cancelled),
    start: null,
    end: null,
    title: null,
    description: null,
    ...values,
  };
}
function recurrence(lines, zone) {
  let rule = null;
  const exceptions = new Map();
  for (const line of lines) {
    const prop = ICAL.Property.fromString(line);
    if (prop.name === "rrule" && !rule) {
      rule = prop.getFirstValue().toString();
    } else if (prop.name === "exdate") {
      for (const t of prop.getValues()) {
        const original = appleTime(t, prop.getParameter("tzid"), zone);
        exceptions.set(original, change(original, true));
      }
    } else throw Error("Unsupported recurrence property: " + prop.name);
  }
  return { rule, exceptions };
}
export function googleEvents(items, fallback) {
  const rows = new Map();
  for (const e of items) {
    if (e.recurringEventId || e.status === "cancelled") continue;
    const zone = validZone(e.start.timeZone || fallback);
    const allDay = !!e.start.date;
    if (rows.has(e.id)) throw Error("Duplicate Google event ID");
    rows.set(e.id, {
      id: e.id,
      title: e.summary || "(Untitled)",
      description: e.description ?? null,
      zone,
      allDay,
      ...interval(googleTime(e.start, zone), googleTime(e.end, zone), allDay),
      ...recurrence(e.recurrence || [], zone),
    });
  }
  for (const e of items) {
    if (!e.recurringEventId) continue;
    const row = rows.get(e.recurringEventId);
    if (!row) {
      if (e.status === "cancelled") continue;
      throw Error("Missing Google recurrence master");
    }
    const original = googleTime(e.originalStartTime, row.zone);
    const cancelled = e.status === "cancelled";
    row.exceptions.set(
      original,
      change(
        original,
        cancelled,
        cancelled
          ? {}
          : {
              title: e.summary || null,
              description: e.description ?? null,
              ...interval(
                googleTime(e.start, row.zone),
                googleTime(e.end, row.zone),
                row.allDay,
              ),
            },
      ),
    );
  }
  return [...rows.values()];
}

function allowedAppleHost(target) {
  return (
    target.protocol === "https:" &&
    !target.username &&
    !target.password &&
    !target.port &&
    /^([a-z0-9-]+-)?caldav\.icloud\.com$/.test(target.hostname)
  );
}

export async function apple(credentials, request = fetch, allowWrites = false) {
  const client = await createDAVClient({
    serverUrl: "https://caldav.icloud.com",
    credentials,
    authMethod: "Basic",
    defaultAccountType: "caldav",
    fetch: async (url, options) => {
      const target = new URL(url);
      if (
        !allowedAppleHost(target) ||
        ![
          "GET",
          "OPTIONS",
          "PROPFIND",
          "REPORT",
          ...(allowWrites ? ["PUT"] : []),
        ].includes(
          options?.method?.toUpperCase() || "GET",
        )
      )
        throw Error("Refused non-read iCloud request or unexpected host");
      const response = await request(target, {
        ...options,
        signal: timeout(),
        redirect: "manual",
      });
      if (
        response.status >= 300 &&
        response.status < 400 &&
        options?.redirect === "manual"
      )
        return response;
      if (
        !response.ok &&
        !(allowWrites && options?.method === "PUT" && response.status === 412)
      )
        throw Error("iCloud returned HTTP " + response.status);
      if (options?.method === "REPORT" && response.status !== 207)
        throw Error("Incomplete CalDAV report");
      return response;
    },
  });
  const calendars = await client.fetchCalendars();
  return calendars
    .filter((c) => !c.components?.length || c.components.includes("VEVENT"))
    .map((c) => ({
      id: new URL(c.url).pathname,
      url: c.url,
      name: String(c.displayName || c.url),
      load: async (zone) =>
        appleEvents(
          await client.fetchCalendarObjects({
            calendar: c,
          }),
          validZone(zone),
        ),
      ...(allowWrites
        ? {
            objects: async () =>
              client.fetchCalendarObjects({
                calendar: c,
                useMultiGet: true,
              }),
            update: (object) =>
              client.updateCalendarObject({ calendarObject: object }),
          }
        : {}),
    }));
}
function appleTime(t, tzid, zone) {
  if (t.isDate) return t.toString();
  const value = t.toString();
  if (value.endsWith("Z")) return local(value, zone);
  if (tzid && tzid !== zone) {
    if (t.zone.tzid === "floating")
      throw Error("Unsupported iCloud zone conversion");
    return local(t.toJSDate(), zone);
  }
  return value;
}
export function appleEvents(objects, fallback) {
  const rows = [];
  for (const obj of objects) {
    const root = new ICAL.Component(ICAL.parse(obj.data));
    const parts = root.getAllSubcomponents("vevent");
    const masters = parts.filter((p) => !p.hasProperty("recurrence-id"));
    if (masters.length !== 1)
      throw Error("Expected one iCloud event master per resource");
    const master = masters[0];
    if (master.getFirstPropertyValue("status") === "CANCELLED") continue;
    const start = master.getFirstProperty("dtstart");
    const allDay = start.getFirstValue().isDate;
    const sourceZone =
      start.getParameter("tzid") ||
      (start.getFirstValue().toString().endsWith("Z") ? "UTC" : fallback);
    const zone = isIanaTimeZone(sourceZone) ? sourceZone : validZone(fallback);
    function fields(p) {
      const e = new ICAL.Event(p);
      if (e.startDate.isDate !== allDay)
        throw Error("Mixed recurrence date types");
      return {
        title: e.summary || null,
        description: e.description ?? null,
        ...interval(
          appleTime(
            e.startDate,
            p.getFirstProperty("dtstart").getParameter("tzid"),
            zone,
          ),
          appleTime(
            e.endDate,
            p.getFirstProperty("dtend")?.getParameter("tzid"),
            zone,
          ),
          allDay,
        ),
      };
    }
    const { rule, exceptions } = recurrence(
      master
        .getAllProperties()
        .filter((p) => ["rrule", "exdate", "rdate", "exrule"].includes(p.name))
        .map((p) => p.toICALString()),
      zone,
    );
    for (const p of parts) {
      if (p === master) continue;
      const rid = p.getFirstProperty("recurrence-id");
      if (
        rid.getParameter("range") ||
        p.getFirstPropertyValue("uid") !== master.getFirstPropertyValue("uid")
      )
        throw Error("Unsupported iCloud recurrence override");
      const original = appleTime(
        rid.getFirstValue(),
        rid.getParameter("tzid"),
        zone,
      );
      const cancelled = p.getFirstPropertyValue("status") === "CANCELLED";
      exceptions.set(
        original,
        change(original, cancelled, cancelled ? {} : fields(p)),
      );
    }
    const row = {
      id: master.getFirstPropertyValue("uid"),
      zone,
      allDay,
      rule,
      exceptions,
      ...fields(master),
    };
    row.title ||= "(Untitled)";
    rows.push(row);
  }
  return rows;
}

// Only write a new resource in a collection discovered through the current account.
export async function createAppleEvent(
  credentials,
  remoteId,
  uid,
  body,
  request = fetch,
) {
  const calendar = (await apple(credentials, request)).find(
    (c) => c.id === remoteId,
  );
  if (!calendar || !/^board-[a-f0-9]{64}$/.test(uid))
    throw Error("Invalid destination");
  const target = new URL(calendar.url);
  if (!allowedAppleHost(target) || target.search || target.hash)
    throw Error("Unexpected iCloud URL");
  target.pathname = target.pathname.replace(/\/?$/, "/") + uid + ".ics";
  const auth =
    "Basic " +
    Buffer.from(credentials.username + ":" + credentials.password).toString(
      "base64",
    );
  const options = { redirect: "error", signal: timeout() };
  const response = await request(target, {
    ...options,
    method: "PUT",
    headers: {
      Authorization: auth,
      "If-None-Match": "*",
      "Content-Type": "text/calendar; charset=utf-8",
    },
    body,
  });
  if (response.status === 201) return;
  if (response.status === 412) {
    // A previous attempt may have succeeded just before the connection dropped.
    const check = await request(target, {
      ...options,
      method: "GET",
      headers: { Authorization: auth },
    });
    if (check.ok) {
      const data = new ICAL.Component(ICAL.parse(await check.text()));
      if (
        data.getFirstSubcomponent("vevent")?.getFirstPropertyValue("uid") ===
        uid
      )
        return;
    }
  }
  throw Error("Could not confirm Apple creation");
}

export class AppleEventConflictError extends Error {
  constructor(message = "Apple event changed since it was imported", remote = null) {
    super(message);
    this.name = "AppleEventConflictError";
    this.remote = remote;
  }
}

export async function updateAppleEvent(
  credentials,
  remoteId,
  uid,
  base,
  desired,
  request = fetch,
) {
  const calendar = (await apple(credentials, request, true)).find(
    (c) => c.id === remoteId,
  );
  if (!calendar) throw new AppleEventConflictError("Apple calendar not found");
  const objects = await calendar.objects();
  const matches = objects.filter((object) => {
    if (typeof object.data !== "string") return false;
    const root = new ICAL.Component(ICAL.parse(object.data));
    return root
      .getAllSubcomponents("vevent")
      .some((event) => event.getFirstPropertyValue("uid") === uid);
  });
  if (matches.length !== 1)
    throw new AppleEventConflictError(
      matches.length ? "Apple UID is not unique" : "Apple event no longer exists",
    );
  const object = matches[0];
  const target = new URL(object.url);
  const collection = new URL(calendar.url);
  if (
    !allowedAppleHost(target) ||
    target.search ||
    target.hash ||
    target.origin !== collection.origin ||
    !target.pathname.startsWith(collection.pathname.replace(/\/?$/, "/")) ||
    !object.etag
  )
    throw Error("Unexpected or unversioned iCloud event resource");

  const currentRows = appleEvents([object], desired.time_zone);
  if (currentRows.length !== 1)
    throw new AppleEventConflictError("Apple event could not be verified");
  const current = importedValues(currentRows[0]);
  if (sameAppleEventValues(current, desired)) return;
  if (!sameAppleEventValues(current, base))
    throw new AppleEventConflictError(
      "Apple event changed since it was imported",
      current,
    );

  const root = new ICAL.Component(ICAL.parse(object.data));
  const events = root.getAllSubcomponents("vevent");
  if (
    events.length !== 1 ||
    events[0].hasProperty("rrule") ||
    events[0].hasProperty("recurrence-id")
  )
    throw new AppleEventConflictError("Recurring events are not editable");
  const event = events[0];
  const summary = event.getFirstProperty("summary");
  if (!summary) throw Error("Apple event is missing summary");
  summary.setValue(desired.title);
  for (const [name, value] of [
    ["dtstart", desired.starts_at],
    ["dtend", desired.ends_at],
  ]) {
    const property = event.getFirstProperty(name);
    if (!property) throw Error("Apple event is missing " + name);
    if (desired.all_day) {
      property.setValue(ICAL.Time.fromString(value));
      property.removeParameter("tzid");
    } else {
      const currentTime = property.getFirstValue();
      const utc =
        !property.getParameter("tzid") && currentTime.zone.tzid === "UTC";
      property.setValue(ICAL.Time.fromString(value + (utc ? "Z" : ""), property));
    }
  }
  const response = await calendar.update({
    ...object,
    data: root.toString() + "\r\n",
  });
  if (response.status === 412)
    throw new AppleEventConflictError("Apple event changed during the edit");
  if (![200, 201, 204].includes(response.status))
    throw Error("iCloud update returned HTTP " + response.status);
}

export function appleEventValues(row) {
  return {
    title: row.title,
    description: row.description ?? null,
    time_zone: row.time_zone ?? row.zone,
    all_day: Number(row.all_day ?? row.allDay),
    starts_at: row.starts_at ?? row.start,
    ends_at: row.ends_at ?? row.end,
    rrule: row.rrule ?? row.rule ?? null,
  };
}

export function sameAppleEventValues(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function importedValues(row) {
  return appleEventValues({
    title: row.title,
    description: row.description,
    time_zone: row.zone,
    all_day: row.allDay,
    starts_at: row.start,
    ends_at: row.end,
    rrule: row.rule,
  });
}
