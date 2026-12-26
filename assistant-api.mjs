import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const defaults = {
  enabled: true,
  address: "http://127.0.0.1:8765",
  timezone: "America/New_York",
  ambient: true,
  soundVolume: 45,
  reminders: true,
  chat: true,
  display: true,
  standby: false,
  timeoutMs: 120000,
  wakeMs: 1500,
  durationMs: 6000,
  minMs: 1000,
  maxMs: 30000,
  fadeInMs: 300,
  fadeOutMs: 1500,
  position: "bottom",
  greetingAgeMs: 30000,
  queueLimit: 5,
};
function configure() {
  const file =
    process.env.ASSISTANT_CONFIG ||
    join(homedir(), ".config/family-calendar/assistant.json");
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const c = { ...defaults };
  for (const [k, v] of Object.entries(defaults)) {
    if (!(k in raw)) continue;
    if (
      typeof raw[k] !== typeof v ||
      (typeof v === "number" &&
        (!Number.isSafeInteger(raw[k]) || raw[k] < 0 || raw[k] > 86400000))
    )
      throw Error(k);
    c[k] = raw[k];
  }
  if (
    !["top", "center", "bottom"].includes(c.position) ||
    c.soundVolume > 100 ||
    !c.timeoutMs ||
    !c.minMs ||
    c.minMs > c.maxMs ||
    !c.queueLimit ||
    c.queueLimit > 30
  )
    throw Error("limits");
  new Intl.DateTimeFormat("en", { timeZone: c.timezone });
  if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/.test(c.address))
    throw Error("address");
  c.address = new URL(c.address).origin;
  if (
    raw.people &&
    Object.keys(raw.people).some((id) => !/^[-a-z0-9_]+$/.test(id))
  )
    throw Error("profile");
  c.people = [
    ...new Set([
      "isaac",
      "kyla",
      "kaylyn",
      "kami",
      "amelia",
      ...Object.keys(raw.people ?? {}),
    ]),
  ].map((id) => {
    const p = {
      id,
      display_name:
        raw.people?.[id]?.display_name ?? id[0].toUpperCase() + id.slice(1),
      calendar_ids: raw.people?.[id]?.calendar_ids ?? [],
      greetings: raw.people?.[id]?.greetings ?? true,
      birthday: raw.people?.[id]?.birthday,
      chalk_color: raw.people?.[id]?.chalk_color,
    };
    if (
      (p.chalk_color != null && typeof p.chalk_color !== "string") ||
      typeof p.display_name !== "string" ||
      !Array.isArray(p.calendar_ids) ||
      !p.calendar_ids.every(Number.isSafeInteger) ||
      typeof p.greetings !== "boolean" ||
      (p.birthday != null &&
        (!/^(\d{4}-)?\d\d-\d\d$/.test(p.birthday) ||
          new Date("2000-" + p.birthday.slice(-5))
            .toISOString()
            .slice(5, 10) !== p.birthday.slice(-5)))
    )
      throw Error("profile");
    return p;
  });
  return c;
}
let config;
try {
  config = configure();
} catch {
  console.warn("Invalid assistant.json. Assistant disabled.");
  config = { enabled: false };
}
const simulate =
  process.env.NODE_ENV === "development" &&
  process.env.CHUCHOTE_SIMULATOR === "1";

const run = promisify(execFile);
const display = [
  "org.gnome.Mutter.DisplayConfig",
  "/org/gnome/Mutter/DisplayConfig",
  "org.gnome.Mutter.DisplayConfig",
  "PowerSaveMode",
];
async function power(sleep) {
  if (!config.display || !config.standby || process.platform !== "linux")
    return false;
  const bus = (op, ...args) =>
    run("busctl", ["--user", op, ...display, ...args], { timeout: 1600 });
  const read = async () => (await bus("get-property")).stdout.trim();
  const mode = sleep ? "1" : "0";
  try {
    if (!/^i [0-3]$/.test(await read())) return false;
    await bus("set-property", "i", mode);
    return (await read()) === "i " + mode;
  } catch {
    return false;
  }
}
let pendingPower = Promise.resolve();
let workers = 0;
function getContext(context) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./assistant-context.mjs", import.meta.url),
      { workerData: { context, path: process.env.DB_PATH || "board.sqlite" } },
    );
    workers++;
    const timer = setTimeout(() => worker.terminate(), 8000);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => {
      workers--;
      clearTimeout(timer);
      reject(Error("Context unavailable"));
    });
  });
}

// The board can read calendar events even when Chuchote is disabled.
export async function boardEvents(req, res) {
  if (req.method !== "GET") return res.writeHead(405).end();
  const boardStart = new URL(req.url, "http://localhost").searchParams.get(
    "from",
  );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(boardStart) ||
    !Number.isFinite(Date.parse(boardStart)) ||
    new Date(boardStart).toISOString().slice(0, 10) !== boardStart
  )
    return res.writeHead(400).end();
  if (workers >= 2) return res.writeHead(503).end();
  const days = 42;
  const timezone = config.timezone ?? defaults.timezone;
  const result = await getContext({ boardStart, days, timezone, people: [] });
  res
    .writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    })
    .end(JSON.stringify(result));
}

export async function assistant(req, res, path) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  const send = (data, status = 200) =>
    res.writeHead(status).end(JSON.stringify(data));
  const fail = (status) => send({ error: "Assistant request failed" }, status);
  const host = req.headers.host,
    port = req.socket.localPort;
  if (
    !["localhost:" + port, "127.0.0.1:" + port].includes(host) ||
    (req.headers.origin && req.headers.origin !== "http://" + host)
  )
    return fail(403);
  const action = path.slice("/api/v1/".length);
  if (
    req.method !==
    (["chat", "transcribe", "assistant/display", "assistant/sound"].includes(action)
      ? "POST"
      : "GET")
  )
    return fail(405);
  if (
    req.method === "POST" &&
    (!req.headers.origin || req.headers["x-board-action"] !== "assistant")
  )
    return fail(403);
  if (action === "assistant/settings") return send({ ...config, simulate });
  if (!config.enabled) return fail(503);
  if (action === "assistant/context") {
    const params = new URL(req.url, "http://" + host).searchParams;
    const days = Number(params.get("days") ?? 30),
      person = params.get("person_id");
    if (
      !Number.isInteger(days) ||
      days < 1 ||
      days > 366 ||
      (person !== null && !config.people.some((p) => p.id === person))
    )
      return send(
        { error: "Expected a household person_id and 1–366 days" },
        400,
      );
    if (workers >= 2) return fail(503);
    const { people, timezone } = config;
    return send(await getContext({ people, timezone, person, days }));
  }
  if (action === "assistant/sound") {
    if (!config.ambient || !config.soundVolume) return res.writeHead(204).end();
    // Use the desktop user's existing notification sound, even before browser interaction.
    try {
      await run(
        "paplay",
        [
          "--volume=" + Math.round((65536 * config.soundVolume) / 100),
          "/usr/share/sounds/freedesktop/stereo/message.oga",
        ],
        { timeout: 4000 },
      );
      return send({ ok: true });
    } catch {
      return fail(503);
    }
  }
  if (action === "assistant/display") {
    const mode = req.headers["x-display-mode"];
    if (mode !== "sleep" && mode !== "wake") return fail(400);
    pendingPower = pendingPower.then(() => power(mode === "sleep"));
    return send({ confirmed: await pendingPower });
  }
  if (new URL(config.address).port === String(port)) return fail(503);
  if (!["events", "health", "presence", "chat", "transcribe"].includes(action))
    return fail(404);
  let body;
  if (action === "chat" || action === "transcribe") {
    if (!config.chat) return fail(403);
  }
  if (action === "chat") {
    const parts = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32768) return fail(413);
      parts.push(chunk);
    }
    try {
      const { message, conversation_id, person_id } = JSON.parse(
        Buffer.concat(parts),
      );
      if (
        typeof message !== "string" ||
        !message.trim() ||
        message.length > 4000 ||
        typeof conversation_id !== "string" ||
        !conversation_id ||
        conversation_id.length > 256 ||
        (person_id !== undefined &&
          !config.people.some((p) => p.id === person_id))
      )
        return fail(400);
      body = JSON.stringify({ message, conversation_id, person_id });
    } catch {
      return fail(400);
    }
  } else if (action === "transcribe") {
    const contentType = req.headers["content-type"]
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase();
    if (!["audio/webm", "audio/mp4"].includes(contentType)) return fail(415);
    const parts = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) return fail(413);
      parts.push(chunk);
    }
    if (!size) return fail(400);
    body = Buffer.concat(parts);
  }
  const stream = action === "events";
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  const timer = setTimeout(
    () => controller.abort(),
    ["chat", "transcribe"].includes(action) ? 90000 : 8000,
  );
  try {
    const response = await fetch(config.address + path, {
      method: req.method,
      body,
      headers: stream
        ? { Accept: "text/event-stream" }
        : action === "transcribe"
          ? { "Content-Type": req.headers["content-type"] }
          : { "Content-Type": "application/json" },
      signal: controller.signal,
      redirect: "error",
    });
    if (!response.ok) return fail(503);
    if (!stream) return send(await response.json());
    if (!response.headers.get("content-type")?.startsWith("text/event-stream"))
      return fail(502);
    clearTimeout(timer);
    res.setHeader("Content-Type", "text/event-stream");
    res.flushHeaders();
    await pipeline(Readable.fromWeb(response.body), res);
  } catch {
    if (!res.headersSent && !res.destroyed) fail(503);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
