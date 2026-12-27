import { TouchKeys, typeKey } from "./TouchKeys";
import { useEffect, useRef, useState, Component, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Keyboard,
  KeyboardOff,
  MessageCircle,
  SendHorizontal,
  X,
  MessagesSquare,
  Mic,
  MicOff,
} from "lucide-react";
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
      <span>Kiesha</span>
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
          aria-label="Chat with Kiesha"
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
  const [dictating, setDictating] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [requestingMic, setRequestingMic] = useState(false);
  const [dictationError, setDictationError] = useState("");
  const captureGeneration = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const id = useRef("");
  const pending = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const [keyboard, showKeyboard] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const transcription = useRef<AbortController | null>(null);
  const stopTimer = useRef<number | undefined>(undefined);
  function cancelDictation() {
    captureGeneration.current++;
    if (stopTimer.current !== undefined) {
      clearTimeout(stopTimer.current);
      stopTimer.current = undefined;
    }
    const active = recorder.current;
    recorder.current = null;
    if (active) {
      active.ondataavailable = null;
      active.onerror = null;
      active.onstop = null;
      if (active.state !== "inactive") active.stop();
    }
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    transcription.current?.abort();
    transcription.current = null;
    chunks.current = [];
    setDictating(false);
    setTranscribing(false);
    setRequestingMic(false);
  }
  function reset() {
    cancelDictation();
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
    if (!open) {
      cancelDictation();
      showKeyboard(false);
    }
  }, [open]);
  useEffect(
    () => () => {
      const active = recorder.current;
      recorder.current = null;
      if (active) {
        active.ondataavailable = null;
        active.onerror = null;
        active.onstop = null;
        if (active.state !== "inactive") active.stop();
      }
      stream.current?.getTracks().forEach((track) => track.stop());
      transcription.current?.abort();
      if (stopTimer.current !== undefined) clearTimeout(stopTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, loading, open, input, keyboard]);
  async function listen() {
    if (dictating) {
      recorder.current?.stop();
      return;
    }
    if (loading || transcribing || requestingMic) return;
    setDictationError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setDictationError("Audio recording isn’t supported in this browser.");
      return;
    }
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
      (type) => MediaRecorder.isTypeSupported(type),
    );
    if (!mimeType) {
      setDictationError("This browser can’t record audio for local dictation.");
      return;
    }
    const generation = ++captureGeneration.current;
    setRequestingMic(true);
    let capture: MediaRecorder | null = null;
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      if (
        generation !== captureGeneration.current ||
        !openRef.current ||
        loading
      ) {
        audioStream.getTracks().forEach((track) => track.stop());
        return;
      }
      setRequestingMic(false);
      stream.current = audioStream;
      chunks.current = [];
      const activeCapture = new MediaRecorder(audioStream, { mimeType });
      capture = activeCapture;
      recorder.current = activeCapture;
      activeCapture.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      activeCapture.onerror = () => {
        setDictationError("Microphone recording failed. Please try again.");
      };
      activeCapture.onstop = async () => {
        if (stopTimer.current !== undefined) {
          clearTimeout(stopTimer.current);
          stopTimer.current = undefined;
        }
        recorder.current = null;
        stream.current?.getTracks().forEach((track) => track.stop());
        stream.current = null;
        setDictating(false);
        const audio = new Blob(chunks.current, {
          type: activeCapture.mimeType,
        });
        chunks.current = [];
        if (!audio.size) {
          setDictationError("No audio was recorded. Please try again.");
          return;
        }
        if (audio.size > 10 * 1024 * 1024) {
          setDictationError("That recording was too long. Please try again.");
          return;
        }
        setTranscribing(true);
        const controller = new AbortController();
        transcription.current = controller;
        try {
          const result = await request("transcribe", {
            method: "POST",
            headers: {
              ...headers,
              "Content-Type": audio.type.split(";")[0],
            },
            body: audio,
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(95000),
            ]),
          });
          if (controller.signal.aborted) return;
          if (typeof result?.text !== "string")
            throw Error("Invalid transcription response");
          if (!result.text.trim()) {
            setDictationError("I didn’t hear any words. Please try again.");
            return;
          }
          edit(result.text.trim().slice(0, 4000));
          setDictationError("");
        } catch {
          if (!controller.signal.aborted)
            setDictationError(
              "Couldn’t transcribe the recording locally. Please try again.",
            );
        } finally {
          if (!controller.signal.aborted) setTranscribing(false);
          if (transcription.current === controller)
            transcription.current = null;
        }
      };
      activeCapture.start(250);
      setDictating(true);
      stopTimer.current = window.setTimeout(() => {
        setDictationError("Recording limit reached.");
        recorder.current?.stop();
      }, 60000);
    } catch {
      if (capture) {
        capture.ondataavailable = null;
        capture.onerror = null;
        capture.onstop = null;
        if (capture.state !== "inactive") capture.stop();
      }
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      recorder.current = null;
      setDictating(false);
      setRequestingMic(false);
      setDictationError(
        "Couldn’t access the microphone. Check browser permission and try again.",
      );
    }
  }
  async function send() {
    const message = input.trim();
    if (!message || loading || dictating || transcribing) return;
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
  const busy = loading || dictating || transcribing || requestingMic;
  if (!open) return null;
  return (
    <div
      className={keyboard ? "conversation typing" : "conversation"}
      role="dialog"
      aria-label="Kiesha"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="chat-row">
        <span>Kiesha</span>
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
        <button aria-label="Close Kiesha" onClick={close}>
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
          <p role="alert">Couldn’t reach Kiesha. Try sending again.</p>
        )}
      </div>
      <div className="chat-compose">
        {keyboard ? (
          <input
            aria-label="Message Kiesha"
            ref={field}
            inputMode="none"
            placeholder="Write a message…"
            maxLength={4000}
            value={input}
            disabled={busy}
            onChange={(e) => edit(e.target.value)}
          />
        ) : (
          <div
            className="dictation-preview"
            aria-label="Dictated message"
            role="status"
            aria-live="polite"
          >
            {input || "Tap Listen and speak your question."}
          </div>
        )}
        <div className="chat-actions">
          <span role="status" aria-live="polite">
            {dictating
              ? "Listening… tap Stop when you’re done."
              : transcribing
                ? "Transcribing on this device…"
                : requestingMic
                  ? "Waiting for microphone permission…"
                  : "Dictation is transcribed on this device."}
          </span>
          {dictationError && <span role="alert">{dictationError}</span>}
          <button
            aria-label={dictating ? "Stop listening" : "Listen for dictation"}
            disabled={loading || transcribing || requestingMic}
            onClick={() => void listen()}
          >
            {dictating ? <MicOff /> : <Mic />}
            {dictating ? "Stop" : "Listen"}
          </button>
          <button
            aria-label={keyboard ? "Hide keyboard" : "Show keyboard"}
            onClick={() => showKeyboard(!keyboard)}
          >
            {keyboard ? <KeyboardOff /> : <Keyboard />}
          </button>
          <button
            aria-label="Send message"
            disabled={busy || !input.trim()}
            onClick={() => void send()}
          >
            <SendHorizontal />
            Send
          </button>
        </div>
      </div>
      {keyboard && (
        <TouchKeys
          key={person}
          press={(key) => typeKey(field.current, key, edit)}
          disabled={busy}
        />
      )}
    </div>
  );
}
