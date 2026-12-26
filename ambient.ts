export type Profile = { id: string; display_name: string; greetings: boolean };
export type Settings = {
  enabled: boolean;
  people: Profile[];
  display: boolean;
  standby: boolean;
  ambient: boolean;
  soundVolume: number;
  reminders: boolean;
  chat: boolean;
  simulate: boolean;
  timeoutMs: number;
  wakeMs: number;
  durationMs: number;
  minMs: number;
  maxMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  position: string;
  greetingAgeMs: number;
  queueLimit: number;
};
export type Presence = {
  present: boolean;
  people: { person_id: string }[];
  unknown_count: number;
};
export type Notice = {
  id: string;
  text: string;
  type: string;
  duration_ms: number;
  created_at: string;
  person_ids?: string[];
};
export type Status = {
  presence?: Presence;
  stream: string;
  display: string;
  last?: string;
  health?: Record<string, unknown>;
  notice?: Notice;
};
export const api = "/api/v1/";
export const headers = {
  "Content-Type": "application/json",
  "X-Board-Action": "assistant",
};
export async function request(path: string, options: RequestInit = {}) {
  const res = await fetch(api + path, {
    signal: AbortSignal.timeout(10000),
    ...options,
  });
  if (!res.ok) throw Error();
  return res.json();
}

export function connect(
  c: Settings,
  simulate: boolean,
  update: (s: Status) => void,
) {
  let status: Status = {
    stream: simulate ? "simulated" : "connecting",
    display: "awake",
  };
  function patch(changes: Partial<Status>) {
    status = { ...status, ...changes };
    update(status);
  }
  const cleanup = new AbortController();
  const { signal } = cleanup;
  const contacts = new Set<string>();
  let source: EventSource | undefined,
    retry = 1000,
    version = 0;
  let reconnect: number,
    idle: number,
    show: number,
    delay: number,
    waking: number,
    refresh: number;
  let hidden = false,
    busy = false,
    chatting = false,
    ready = true,
    generation = 0;
  let lock: WakeLockSentinel | undefined;
  const queue: Notice[] = [];
  const seen = new Set<string>();
  const valid = (n: Notice) =>
    Number.isFinite(Date.parse(n.created_at)) &&
    Date.now() - Date.parse(n.created_at) <
      (n.type === "greeting" ? c.greetingAgeMs : 300000);
  function next() {
    if (
      signal.aborted ||
      busy ||
      chatting ||
      !ready ||
      hidden ||
      document.hidden ||
      status.notice ||
      !queue.length
    )
      return;
    const n = queue.shift()!;
    if (!valid(n)) return next();
    patch({ notice: n });
    // Play once at presentation, after waking and queue checks. Never delay the bubble.
    if (c.soundVolume)
      void request("assistant/sound", {
        method: "POST",
        headers,
        signal,
      }).catch(() => {});

    show = window.setTimeout(
      () => {
        patch({ notice: undefined });
        next();
      },
      c.fadeInMs + n.duration_ms + c.fadeOutMs,
    );
  }
  function message(n: Notice) {
    if (
      !n ||
      typeof n.text !== "string" ||
      !n.text.trim() ||
      typeof n.id !== "string" ||
      !n.id ||
      typeof n.created_at !== "string" ||
      !["reminder", "announcement", "greeting"].includes(n.type) ||
      seen.has(n.id) ||
      !valid(n) ||
      Date.parse(n.created_at) > Date.now() + 60000
    )
      return;
    if (
      n.person_ids !== undefined &&
      (!Array.isArray(n.person_ids) ||
        !n.person_ids.every((id) => typeof id === "string"))
    )
      return;
    seen.add(n.id);
    if (seen.size > 512) seen.delete(seen.values().next().value!);
    patch({ last: n.text });
    if (
      !c.ambient ||
      (n.type === "reminder" && !c.reminders) ||
      (n.type === "greeting" &&
        c.people.some((p) => !p.greetings && n.person_ids?.includes(p.id)))
    )
      return;
    const duration_ms = Math.max(
      c.minMs,
      Math.min(
        c.maxMs,
        Number.isFinite(n.duration_ms) ? n.duration_ms : c.durationMs,
      ),
    );
    queue.push({ ...n, duration_ms });
    queue.sort(
      (a, b) => Number(b.type === "reminder") - Number(a.type === "reminder"),
    );
    if (queue.length > c.queueLimit) {
      const i = queue.findIndex((n) => n.type !== "reminder");
      queue.splice(Math.max(0, i), 1);
    }
    next();
  }

  async function hold() {
    if (
      !c.display ||
      !status.presence ||
      hidden ||
      document.hidden ||
      lock ||
      !navigator.wakeLock
    )
      return;
    try {
      const token = await navigator.wakeLock.request("screen");
      if (signal.aborted || !status.presence || hidden || lock) {
        await token.release();
        return;
      }
      lock = token;
      token.onrelease = () => {
        if (lock === token) lock = undefined;
      };
    } catch {
      /* OS or browser policy may deny wake locks. */
    }
  }
  async function power(mode: string) {
    if (!c.standby || simulate) return false;
    try {
      return (
        await request("assistant/display", {
          method: "POST",
          headers: { ...headers, "X-Display-Mode": mode },
        })
      ).confirmed;
    } catch {
      return false;
    }
  }
  function arm() {
    clearTimeout(idle);
    if (
      !c.display ||
      !c.standby ||
      hidden ||
      status.display === "waking" ||
      contacts.size ||
      status.presence?.present !== false ||
      document.hidden
    )
      return;
    idle = window.setTimeout(async () => {
      if (
        contacts.size ||
        document.hidden ||
        status.presence?.present !== false
      )
        return;
      hidden = true;
      ready = false;
      const id = ++generation;
      clearTimeout(show);
      patch({ display: "blackout", notice: undefined });
      void lock?.release();
      lock = undefined;
      if ((await power("sleep")) && generation === id)
        patch({ display: "standby" });
    }, c.timeoutMs);
  }
  function visible() {
    if (document.hidden || hidden || signal.aborted) return;
    void hold();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!hidden && !signal.aborted && status.display === "awake") {
          ready = true;
          next();
        }
      }),
    );
  }
  async function wake() {
    if (!hidden) {
      arm();
      return;
    }
    hidden = false;
    const id = ++generation;
    patch({ display: "waking" });
    const confirmed = await power("wake");
    if (id !== generation) return;
    waking = window.setTimeout(
      () => {
        if (id !== generation) return;
        patch({ display: "awake" });
        visible();
        arm();
      },
      confirmed ? c.wakeMs : 0,
    );
  }
  function presence(p: Presence) {
    if (
      !p ||
      typeof p.present !== "boolean" ||
      !Array.isArray(p.people) ||
      !p.people.every((x) => typeof x?.person_id === "string") ||
      !Number.isInteger(p.unknown_count) ||
      p.unknown_count < 0
    )
      return false;
    clearTimeout(refresh);
    version++;
    const change = status.presence?.present !== p.present;
    patch({ presence: p });
    if (change) void hold();
    if (p.present) void wake();
    else if (change) arm();
    return true;
  }
  function offline() {
    version++;
    clearTimeout(refresh);
    void lock?.release();
    lock = undefined;
    patch({ stream: "offline", presence: undefined, health: undefined });
    void wake();
  }
  // Match the board's touch fallback. A contact can emit both event families.
  function activity(e: PointerEvent | TouchEvent) {
    const down = e.type === "pointerdown" || e.type === "touchstart";
    const ids =
      "changedTouches" in e
        ? Array.from(e.changedTouches, (t) => "t" + t.identifier)
        : ["p" + e.pointerId];
    for (const id of ids)
      if (down) contacts.add(id);
      else contacts.delete(id);
    if (down) {
      clearTimeout(delay);
      busy = true;
      if (hidden || status.display === "waking") {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
      }
      void wake();
    } else if (!contacts.size) {
      arm();
      clearTimeout(delay);
      delay = window.setTimeout(() => {
        busy = false;
        next();
      }, 500);
    }
  }
  for (const name of [
    "pointerdown",
    "pointerup",
    "pointercancel",
    "touchstart",
    "touchend",
    "touchcancel",
  ] as const)
    window.addEventListener(name, activity, {
      capture: true,
      passive: false,
      signal,
    });
  window.addEventListener("keydown", () => void wake(), {
    capture: true,
    signal,
  });
  document.addEventListener(
    "visibilitychange",
    () => {
      visible();
      arm();
    },
    { signal },
  );
  visible();
  async function snapshot() {
    const v = ++version;
    try {
      const p = await request("presence", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      });
      if (!signal.aborted && v === version && !presence(p)) throw Error();
    } catch {
      if (!signal.aborted && v === version) {
        patch({ presence: undefined });
        void wake();
        clearTimeout(refresh);
        refresh = window.setTimeout(snapshot, 15000);
      }
    }
  }
  async function health() {
    try {
      const h = await request("health");
      if (!signal.aborted && status.stream === "connected")
        patch({ health: h });
    } catch {
      if (!signal.aborted) patch({ health: undefined });
    }
  }
  function open() {
    const stream = (source = new EventSource(api + "events"));
    stream.onopen = () => {
      retry = 1000;
      patch({ stream: "connected" });
      void snapshot();
      void health();
    };
    stream.onerror = () => {
      stream.close();
      offline();
      reconnect = window.setTimeout(open, retry);
      retry = Math.min(retry * 2, 30000);
    };
    for (const name of [
      "person.arrived",
      "person.departed",
      "presence.changed",
      "message.created",
    ]) {
      stream.addEventListener(name, (e) => {
        try {
          const data = JSON.parse((e as MessageEvent).data);
          if (name === "message.created") message(data);
          else if (
            data &&
            typeof data === "object" &&
            !Array.isArray(data) &&
            !presence(data)
          ) {
            if (name === "person.arrived") {
              patch({ presence: undefined });
              clearTimeout(idle);
              void wake();
            }
            void snapshot();
          }
        } catch {
          /* Ignore invalid SSE data. */
        }
      });
    }
  }
  if (!simulate) open();
  else patch({ stream: "simulated" });
  return {
    chat(open: boolean) {
      chatting = open;
      if (!open) next();
    },
    simulate(action: string) {
      if (!simulate) return;
      if (action === "Offline") return offline();
      patch({ stream: "simulated" });
      if (["Greeting", "Reminder"].includes(action)) {
        message({
          id: crypto.randomUUID(),
          type: action.toLowerCase(),
          text:
            action === "Greeting"
              ? "Good morning, Kyla!"
              : "Time to leave for piano.",
          created_at: new Date().toISOString(),
          duration_ms: c.durationMs,
        });
      } else
        presence({
          present: action !== "Depart",
          people: (action === "Kyla"
            ? ["kyla"]
            : action === "Family"
              ? ["kyla", "isaac"]
              : []
          ).map((person_id) => ({ person_id })),
          unknown_count: action === "Guest" ? 1 : 0,
        });
    },
    stop() {
      cleanup.abort();
      source?.close();
      generation++;
      for (const timer of [reconnect, idle, show, delay, waking, refresh])
        clearTimeout(timer);
      void lock?.release();
      if (hidden) void power("wake");
    },
  };
}
