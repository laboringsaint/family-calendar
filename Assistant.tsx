import { useEffect, useRef, useState, Component, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MessageCircle, SendHorizontal, X, MessagesSquare } from "lucide-react";
import {
  connect,
  request,
  headers,
  type Notice,
  type Settings,
  type Status,
} from "./ambient";
import "./assistant.css";

export class AssistantBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Assistant() {
  const [settings, set] = useState<Settings>();
  useEffect(() => {
    const controller = new AbortController();
    request("assistant/settings", { signal: controller.signal })
      .then((c) => {
        if (c.enabled) set(c);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return settings ? <Companion c={settings} /> : null;
}

function Bubble({ n, c }: { n: Notice; c: Settings }) {
  return (
    <div
      role="status"
      className={"greeting " + c.position}
      style={{
        animationDuration: c.fadeInMs + "ms," + c.fadeOutMs + "ms",
        animationDelay: "0ms," + (n.duration_ms + c.fadeInMs) + "ms",
      }}
    >
      <span>Chuchote</span>
      {n.text}
    </div>
  );
}

function Companion({ c }: { c: Settings }) {
  const [s, set] = useState<Status>({ stream: "connecting", display: "awake" });
  const [open, toggle] = useState(false);
  const controller = useRef<ReturnType<typeof connect> | null>(null);
  const query = new URLSearchParams(location.search);
  const sim = c.simulate && query.has("simulate");
  useEffect(() => {
    const client = connect(c, sim, set);
    controller.current = client;
    return () => client.stop();
  }, [c, sim]);
  useEffect(() => controller.current?.chat(open), [open]);
  const known = c.people.filter((p) =>
    s.presence?.people.some((x) => x.person_id === p.id),
  );
  const single =
    s.presence?.present &&
    s.presence.people.length === 1 &&
    s.presence.unknown_count === 0
      ? known[0]?.id
      : undefined;
  const asleep = s.display !== "awake";
  return (
    <>
      {c.chat && (
        <button
          className="companion"
          aria-label="Chat with Chuchote"
          onClick={() => toggle(!open)}
        >
          <MessageCircle />
        </button>
      )}
      {createPortal(
        <>
          {c.chat && (
            <Chat
              c={c}
              single={single}
              group={
                s.presence?.people
                  .map((p) => p.person_id)
                  .sort()
                  .join(",") +
                ";" +
                s.presence?.unknown_count
              }
              open={open}
              close={() => toggle(false)}
            />
          )}
          {s.notice && !open && <Bubble key={s.notice.id} n={s.notice} c={c} />}
          {(sim || query.has("assistant")) && (
            <div className="assistant-debug">
              <pre>
                {JSON.stringify(
                  {
                    ...s,
                    notice: undefined,
                    recognized: known.map((p) => p.display_name),
                  },
                  null,
                  2,
                )}
              </pre>
              {sim &&
                [
                  "Kyla",
                  "Family",
                  "Guest",
                  "Depart",
                  "Greeting",
                  "Reminder",
                  "Offline",
                ].map((action) => (
                  <button
                    key={action}
                    onClick={() => controller.current?.simulate(action)}
                  >
                    {action}
                  </button>
                ))}
            </div>
          )}
          {asleep && <div className="blackout" data-mode={s.display} />}
        </>,
        document.body,
      )}
    </>
  );
}

function Chat({
  c,
  single,
  group,
  open,
  close,
}: {
  c: Settings;
  single?: string;
  group: string;
  open: boolean;
  close: () => void;
}) {
  const [selected, select] = useState<string>();
  useEffect(() => {
    select(undefined);
  }, [group]);
  const person = selected ?? single;
  const [history, set] = useState<{ mine: boolean; text: string }[]>([]);
  const [input, edit] = useState("");
  const [loading, wait] = useState(false);
  const [failure, error] = useState(false);
  const id = useRef("");
  const pending = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  function reset() {
    pending.current?.abort();
    pending.current = null;
    id.current = crypto.randomUUID();
    set([]);
    edit("");
    wait(false);
    error(false);
  }
  useEffect(() => {
    reset();
    return () => pending.current?.abort();
  }, [person]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, loading, open]);
  async function send() {
    const message = input.trim();
    if (!message || loading) return;
    const controller = (pending.current = new AbortController());
    edit("");
    wait(true);
    error(false);
    set((h) => [...h, { mine: true, text: message }]);
    try {
      const result = await request("chat", {
        method: "POST",
        headers,
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(95000),
        ]),
        body: JSON.stringify({
          conversation_id: id.current,
          person_id: person || undefined,
          message,
        }),
      });
      if (controller.signal.aborted) return;
      if (
        typeof result?.text !== "string" ||
        !result.text.trim() ||
        typeof result.conversation_id !== "string" ||
        !result.conversation_id
      )
        throw Error();
      id.current = result.conversation_id;
      set((h) => [...h.slice(-99), { mine: false, text: result.text }]);
    } catch {
      if (!controller.signal.aborted) {
        error(true);
        edit(message);
        set((h) => h.slice(0, -1));
      }
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  if (!open) return null;
  return (
    <div
      className="conversation"
      role="dialog"
      aria-label="Chuchote"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="chat-row">
        <span>Chuchote</span>
        <select
          aria-label="Speaking as"
          value={person ?? ""}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Guest</option>
          {c.people.map((p) => (
            <option value={p.id} key={p.id}>
              {p.display_name}
            </option>
          ))}
        </select>
        <button
          aria-label="New conversation"
          onClick={() => {
            select(undefined);
            reset();
          }}
        >
          <MessagesSquare /> New
        </button>
        <button aria-label="Close Chuchote" onClick={close}>
          <X />
        </button>
      </div>
      <div ref={log} role="log">
        {!history.length && !failure && (
          <p>Ask me about the family calendar.</p>
        )}
        {history.map((m, i) => (
          <p key={i} className={m.mine ? "mine" : ""}>
            {m.text}
          </p>
        ))}
        {loading && <p>Thinking…</p>}
        {failure && (
          <p role="alert">Couldn’t reach Chuchote. Try sending again.</p>
        )}
      </div>
      <form
        className="chat-row"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="Message Chuchote"
          placeholder="Write a message…"
          inputMode="text"
          enterKeyHint="send"
          maxLength={4000}
          value={input}
          disabled={loading}
          onChange={(e) => edit(e.target.value)}
        />
        <button aria-label="Send message" disabled={loading || !input.trim()}>
          <SendHorizontal />
        </button>
      </form>
    </div>
  );
}
