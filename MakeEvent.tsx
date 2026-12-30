import { noteInk, paint, type Stroke } from "./ink";
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { CalendarPlus, X } from "lucide-react";
import { TouchKeys, typeKey } from "./TouchKeys";
import "./make-event.css";

type Destination = { id: number; name: string; time_zone: string };
type Pending = { id: number; title: string; calendar_id: number };
type Props = { date: string; refresh: () => void };

async function call(
  date: string,
  action: string,
  fields: object = {},
  signal?: AbortSignal,
) {
  const response = await fetch("/api/calendar/handwriting", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Board-Action": "handwriting",
    },
    body: JSON.stringify({ date, action, ...fields }),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(data?.error || "Couldn’t reach the board. Try again.");
  return data;
}

// Copy only this tile's transparent ink. Preserve erasures and omit the grid,
// date number, event labels, stickers and all neighboring tiles.
function picture(strokes: Stroke[]) {
  const source = document.querySelector<HTMLCanvasElement>(".detail canvas")!;
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 1024 / Math.max(source.width, source.height));
  canvas.width = source.width * ratio;
  canvas.height = source.height * ratio;
  const ctx = canvas.getContext("2d")!;
  for (const stroke of strokes) paint(canvas, stroke);
  ctx.fillStyle = "black";
  ctx.globalCompositeOperation = "source-in";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL().split(",")[1];
}

export function MakeEvent({ date, refresh }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="done make-event" onClick={() => setOpen(true)}>
        <CalendarPlus /> Make event
      </button>
      {open &&
        createPortal(
          <Review date={date} refresh={refresh} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function TimePicker({
  label,
  value,
  change,
  disabled,
}: {
  label: string;
  value: string;
  change: (s: string) => void;
  disabled: boolean;
}) {
  const [hour, minute = "00"] = value.split(":");
  return (
    <div className="time-picker">
      {label}
      <select
        disabled={disabled}
        aria-label={label + " hour"}
        value={hour}
        onChange={(e) => change(e.target.value + ":" + minute)}
      >
        <option disabled value="">
          Hour
        </option>
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={String(h).padStart(2, "0")}>
            {h % 12 || 12}
            {h < 12 ? " am" : " pm"}
          </option>
        ))}
      </select>
      <select
        disabled={disabled || !hour}
        aria-label={label + " minutes"}
        value={minute}
        onChange={(e) => change(hour + ":" + e.target.value)}
      >
        {Array.from({ length: 60 }, (_, m) => (
          <option key={m}>{String(m).padStart(2, "0")}</option>
        ))}
      </select>
    </div>
  );
}

function Review({ date, refresh, close }: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [targets, setTargets] = useState<Destination[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [target, choose] = useState("");
  const [title, edit] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [timed, setTimed] = useState(false);
  const [reading, setReading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{
    id: number;
    sent: boolean;
    calendar_id: number;
  }>();
  const [ink] = useState(() => noteInk(date));
  const [existing, setExisting] = useState<
    (Pending & { name: string; starts_at: string })[]
  >([]);
  const [match, setMatch] = useState("");
  const [linked, setLinked] = useState<Set<string>>();
  const [selection, select] = useState<Stroke[]>([]);
  const [link, setLink] = useState(true);
  const [preview, setPreview] = useState("");
  const reader = useRef<AbortController | null>(null);
  useEffect(() => {
    modal.current!.showModal();
    const abort = new AbortController();
    call(date, "options", {}, abort.signal)
      .then(({ calendars, pending, linked, existing }) => {
        setExisting(existing ?? []);
        setLinked(new Set(linked));
        setTargets(calendars);
        setPending(pending);
        if (calendars.length === 1) choose(String(calendars[0].id));
      })
      .catch(() => setMessage("Unable to load Apple calendars."));
    return () => abort.abort();
  }, [date]);
  useEffect(() => {
    if (!preview) return;
    const abort = (reader.current = new AbortController());
    call(date, "read", { image: preview }, abort.signal)
      .then((d) => {
        if (abort.signal.aborted) return;
        edit(d.title);
        setStart(d.start);
        setEnd(d.end);
        setTimed(!!(d.start || d.end));
        if (!d.title) setMessage("Check the handwriting and enter one event.");
      })
      .catch((e) => {
        if (!abort.signal.aborted) setMessage(e.message);
      })
      .finally(() => setReading(false));
    return () => abort.abort();
  }, [date, preview]);
  async function linkExisting() {
    const event = existing.find((e) => String(e.id) === match);
    if (!event || saving) return;
    setSaving(true);
    try {
      await call(date, "link", {
        ...event,
        stroke_ids: selection.filter((s) => s.color).map((s) => s.id),
      });
      refresh();
      close();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again.");
      setSaving(false);
    }
  }
  async function save(retry?: { id: number; calendar_id: number }) {
    if (saving) return;
    reader.current?.abort();
    setSaving(true);
    setMessage("");
    try {
      const calendar_id = retry?.calendar_id ?? Number(target);
      const report = retry
        ? await call(date, "retry", { id: retry.id, calendar_id })
        : await call(date, "save", {
            title,
            link,
            stroke_ids: selection.filter((s) => s.color).map((s) => s.id),
            calendar_id,
            start: timed ? start : "",
            end: timed ? end : "",
          });
      setResult({ ...report, calendar_id });
      refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="themes review"
      data-protected={saving || (preview && !result) ? "" : undefined}
      aria-label="Review handwritten event"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <div>
        <button
          className="close-theme"
          disabled={saving}
          aria-label="Close event"
          onClick={close}
        >
          <X />
        </button>
        <h2>
          {new Date(date + "T12:00").toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </h2>
        {result ? (
          <div role="status">
            <p>
              {result.sent
                ? "Saved to the board and Apple Calendar."
                : "Saved on the board. Apple hasn’t confirmed yet."}
            </p>
            {message && <p>{message}</p>}
            {!result.sent && (
              <button disabled={saving} onClick={() => save(result)}>
                {saving ? "Sending…" : "Retry Apple"}
              </button>
            )}
            <button onClick={close} disabled={saving}>
              Back to handwriting
            </button>
          </div>
        ) : !preview ? (
          <div>
            {linked && <NotePicker ink={ink} linked={linked} select={select} />}
            <button
              disabled={saving || !!match || !selection.some((s) => s.color)}
              onClick={() => setPreview(picture(selection))}
            >
              Review note
            </button>
            {existing.length > 0 && (
              <div>
                <select
                  aria-label="Existing Apple event"
                  value={match}
                  disabled={saving}
                  onChange={(e) => setMatch(e.target.value)}
                >
                  <option value="">Choose an existing Apple event</option>
                  {existing.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title} · {e.starts_at.slice(11, 16) || "All day"} ·{" "}
                      {e.name}
                    </option>
                  ))}
                </select>
                <button
                  disabled={saving || !match || !selection.some((s) => s.color)}
                  onClick={linkExisting}
                >
                  Link note
                </button>
                {match && (
                  <div>
                    Only the note will show. Deleting the event will remove this
                    note.
                  </div>
                )}
              </div>
            )}
            {pending.map((p) => (
              <button key={p.id} disabled={saving} onClick={() => save(p)}>
                Retry Apple · {p.title}
              </button>
            ))}
            <div role="status">{message}</div>
          </div>
        ) : (
          <div className="review-body">
            <div>
              <img
                src={"data:image/png;base64," + preview}
                alt="Your handwriting"
              />
              <label className="link-note">
                <input
                  type="checkbox"
                  checked={link}
                  disabled={saving}
                  onChange={(e) => setLink(e.target.checked)}
                />
                Remove this note when the event is deleted
              </label>
            </div>
            <div>
              <label>
                Apple calendar
                <select
                  aria-label="Apple calendar"
                  value={target}
                  onChange={(e) => choose(e.target.value)}
                  disabled={saving}
                >
                  <option value="">Choose calendar</option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.time_zone}
                    </option>
                  ))}
                </select>
              </label>
              {!targets.length && <div>Sync Kyla’s Apple calendar first.</div>}
              <label>
                Title
                <input
                  aria-label="Event title"
                  ref={field}
                  disabled={reading || saving}
                  inputMode="none"
                  maxLength={160}
                  value={title}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <div className="event-times">
                <button
                  disabled={saving || reading}
                  aria-pressed={!timed}
                  onClick={() => setTimed(!timed)}
                >
                  {timed ? "Use all day" : "All day ✓"}
                </button>
                {timed ? (
                  <>
                    <TimePicker
                      label="Start"
                      value={start}
                      change={setStart}
                      disabled={saving}
                    />
                    <TimePicker
                      label="End"
                      value={end}
                      change={setEnd}
                      disabled={saving}
                    />
                  </>
                ) : (
                  <button
                    disabled={saving || reading}
                    onClick={() => setTimed(true)}
                  >
                    Set times
                  </button>
                )}
              </div>
              {timed && !reading && (!start || end <= start) && (
                <div>Choose a start and a later end on this date.</div>
              )}
              {reading ? (
                <button
                  onClick={() => {
                    reader.current?.abort();
                    setReading(false);
                  }}
                >
                  Reading… Tap to type instead
                </button>
              ) : (
                <button
                  className="event-save"
                  disabled={
                    saving ||
                    !title.trim() ||
                    !target ||
                    (timed && (!start || end <= start))
                  }
                  onClick={() => save()}
                >
                  {saving ? "Saving…" : "Save to Apple"}
                </button>
              )}
              <div role="status">{message}</div>
              <TouchKeys
                press={(key) => typeKey(field.current, key, edit)}
                disabled={saving || reading}
              />
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function NotePicker({
  ink,
  linked,
  select,
}: {
  ink: Stroke[];
  linked: Set<string>;
  select: (s: Stroke[]) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<number[]>([]);
  const origin = useRef<number[]>([]);
  const [chosen, choose] = useState<Stroke[]>([]);
  useEffect(() => {
    const canvas = ref.current!;
    const source = document.querySelector<HTMLCanvasElement>(".detail canvas")!;
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext("2d")!;
    for (const s of ink) {
      ctx.globalAlpha = !s.color
        ? 1
        : linked.has(s.id!)
          ? 0.14
          : chosen.length && !chosen.includes(s)
            ? 0.35
            : 1;
      paint(canvas, s);
    }
  }, [chosen, ink, linked]);
  function move(e: React.PointerEvent<HTMLCanvasElement>, finish = false) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height;
    if (e.type === "pointerdown") {
      if (origin.current.length) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      origin.current = [x, y, e.pointerId];
      choose([]);
      select([]);
    }
    const [a, b, pointer] = origin.current;
    if (pointer !== e.pointerId) return;
    const left = Math.min(a, x),
      top = Math.min(b, y),
      right = Math.max(a, x),
      bottom = Math.max(b, y);
    setBox([left, top, right - left, bottom - top]);
    if (!finish) return;
    origin.current = [];
    // Keep whole strokes and replay erasures in their original order.
    const strokes = ink.filter(
      (s) =>
        !s.color ||
        (!linked.has(s.id!) &&
          s.points.every(
            ([u, v]) => u >= left && u <= right && v >= top && v <= bottom,
          )),
    );
    choose(strokes);
    select(strokes);
  }
  return (
    <>
      <div>Drag a box around one whole note. Linked notes are dimmed.</div>
      <div className="note-picker">
        <canvas
          ref={ref}
          onPointerDown={(e) => move(e)}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerCancel={() => {
            origin.current = [];
            setBox([]);
          }}
        />
        {box.length > 0 && (
          <span
            style={{
              left: box[0] * 100 + "%",
              top: box[1] * 100 + "%",
              width: box[2] * 100 + "%",
              height: box[3] * 100 + "%",
            }}
          />
        )}
      </div>
    </>
  );
}
