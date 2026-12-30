import { MakeEvent } from "./MakeEvent";
import { Assistant, AssistantBoundary } from "./Assistant";
import { useEvents, DayEvents, type Entry } from "./DayEvents";
import { CalendarSync } from "./CalendarSync";
import { EditAppleEvent } from "./EditAppleEvent";
import { Stickers } from "./Stickers";
import { Flourish, ThemePicker, currentTheme } from "./themes";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Mic,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Undo2,
  Redo2,
  Eraser,
  Maximize,
  Minimize,
  Layers,
  PenLine,
  Check,
  Phone,
  Star,
} from "lucide-react";
import "@fontsource/caveat/latin-600.css";
import "@fontsource/patrick-hand/latin-400.css";
import "@fontsource/caveat-brush/latin-400.css";
import { Ink, load, useBoard, historyStep } from "./ink";
import "./style.css";
const colors = [
  "#faf7e8",
  "#ffdb74",
  "#ff9083",
  "#f5a6cd",
  "#bea6ff",
  "#85cfff",
  "#83dfbc",
];
const names = ["White", "Yellow", "Coral", "Pink", "Lavender", "Blue", "Mint"];
function key(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function TileButton({
  events,
  date,
  label,
  disabled,
  selected,
  select,
  open,
  className,
}: {
  events?: Entry[];
  date?: Date;
  label?: string;
  disabled: boolean;
  selected: boolean;
  select: () => void;
  open: () => void;
  className?: string;
}) {
  // A single contact can generate pointerup, touchend and then click.
  // Consume it once, but also accept devices delivering only button clicks.
  const contact = useRef<{ x: number; y: number } | null>(null);
  const skipClick = useRef(false);
  function begin(p: { clientX: number; clientY: number }) {
    contact.current = { x: p.clientX, y: p.clientY };
    skipClick.current = false;
  }
  function cancel() {
    contact.current = null;
    skipClick.current = true;
  }
  function move(p: { clientX: number; clientY: number }) {
    const down = contact.current;
    if (
      down &&
      Math.hypot(p.clientX - down.x, p.clientY - down.y) >
        Math.max(24, innerWidth * 0.014)
    )
      cancel();
  }
  function release(p: { clientX: number; clientY: number }) {
    move(p);
    if (!contact.current) return;
    cancel();
    if (!disabled) select();
  }
  return (
    <button
      disabled={disabled}
      aria-label={"Edit " + (date ? key(date) : label)}
      aria-pressed={selected}
      title="Tap twice to edit"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0))
          return cancel();
        begin(e);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={cancel}
      onTouchStart={(e) =>
        e.touches.length === 1 ? begin(e.touches[0]) : cancel()
      }
      onTouchMove={(e) =>
        e.touches.length === 1 ? move(e.touches[0]) : cancel()
      }
      onTouchEnd={(e) => {
        if (e.touches.length || e.changedTouches.length !== 1) return cancel();
        release(e.changedTouches[0]);
      }}
      onTouchCancel={cancel}
      onClick={(e) => {
        if (e.detail === 0) open();
        else if (!skipClick.current) select();
        skipClick.current = false;
      }}
    >
      {date && (
        <span className="tile-content">
          <span className={`day-number ${className}`}>{date.getDate()}</span>
          {events && <DayEvents entries={events} />}
        </span>
      )}
      {selected && <strong>Tap to edit</strong>}
    </button>
  );
}

function ChatLauncher() {
  const [starting, setStarting] = useState(false);
  const fallback = useRef<HTMLDialogElement>(null);
  async function launch() {
    setStarting(true);
    try {
      const response = await fetch("/api/desktop/chatgpt", {
        method: "POST",
        headers: { "X-Board-Action": "launch" },
        signal: AbortSignal.timeout(22000),
      });
      if (!response.ok) fallback.current?.showModal();
    } catch {
      fallback.current?.showModal();
    } finally {
      setStarting(false);
    }
  }
  return (
    <>
      <button
        className="chat-launch"
        aria-label="Start ChatGPT Voice"
        disabled={starting}
        onClick={launch}
      >
        <Mic /> {starting ? "Starting…" : "Voice"}
      </button>
      <dialog
        className="themes chat-help"
        aria-label="ChatGPT launch options"
        ref={fallback}
      >
        <div>
          <h2>Couldn’t start ChatGPT Voice</h2>
          <p>Open ChatGPT in a separate browser window instead?</p>
          <form method="dialog">
            <button>Cancel</button>
            <a
              href="https://chatgpt.com/"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => fallback.current?.close()}
            >
              Open in browser
            </a>
          </form>
        </div>
      </dialog>
    </>
  );
}

function Board() {
  const [today, setToday] = useState(new Date()),
    [month, setMonth] = useState(today);
  const [zoom, setZoom] = useState<
      Date | { id: string; label: string; ratio: number }
    >(),
    [overlay, setOverlay] = useState(false),
    [open, setOpen] = useState(true);
  const [color, setColor] = useState(colors[0]),
    [size, setSize] = useState(4),
    [full, setFull] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [editingAppleEvent, setEditingAppleEvent] = useState<number>();
  useEffect(() => setSelected(undefined), [month, overlay, zoom]);
  const lastWriting = useRef(0);
  const timedOut = useRef<{ id: string; until: number } | null>(null);
  function tapDate(date: Date) {
    const id = key(date);
    const previous = timedOut.current;
    if (previous?.id === id && performance.now() < previous.until) {
      // A continuing burst of taps must stop before it can reopen this date.
      previous.until = performance.now() + 2000;
      return;
    }
    if (selected === id) setZoom(date);
    else setSelected(id);
  }
  useEffect(() => {
    if (!selected || !/^\d{4}-/.test(selected)) return;
    const timer = window.setTimeout(() => setSelected(undefined), 1500);
    return () => clearTimeout(timer);
  }, [selected]);
  useEffect(() => {
    if (!(zoom instanceof Date) || editingAppleEvent !== undefined) return;
    const id = key(zoom);
    const idle = 3 * 60_000;
    lastWriting.current = performance.now();
    let timer: number;
    function checkIdle() {
      const remaining = lastWriting.current + idle - performance.now();
      if (remaining > 0) {
        timer = window.setTimeout(checkIdle, Math.ceil(remaining));
        return;
      }
      // Keep a draft or upload safe, but allow an empty note picker to expire.
      if (document.querySelector("dialog.review[open][data-protected]")) {
        timer = window.setTimeout(checkIdle, idle);
        return;
      }
      timedOut.current = { id, until: performance.now() + 2000 };
      setZoom(undefined);
    }
    timer = window.setTimeout(checkIdle, idle);
    return () => clearTimeout(timer);
  }, [zoom, editingAppleEvent]);
  const state = useBoard();
  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      if (key(d) !== key(today)) {
        if (key(today).slice(0, 7) === key(month).slice(0, 7)) setMonth(d);
        setToday(d);
      }
    }, 30000);
    const change = () => setFull(!!document.fullscreenElement);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoom(undefined);
    };
    document.addEventListener("fullscreenchange", change);
    window.addEventListener("keydown", escape);
    return () => {
      clearInterval(timer);
      document.removeEventListener("fullscreenchange", change);
      window.removeEventListener("keydown", escape);
    };
  }, [month, today]);
  const y = month.getFullYear(),
    m = month.getMonth(),
    offset = new Date(y, m, 1).getDay();
  const rows = Math.max(
    5,
    Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7),
  );
  const {events,refresh,failed}=useEvents(key(new Date(y,m,1-offset)));
  const agenda=zoom instanceof Date ? events[key(zoom)] : undefined;
  const ink = { color, size };
  const [theme, setTheme] = useState(currentTheme);
  const party = theme === "Kyla’s Bash";
  const dateStyle = (d: Date) => {
    const style =
      key(d) === key(today) ? "now" : d.getMonth() !== m ? "muted" : "";
    return party && d.getMonth() === 5 && d.getDate() === 15
      ? style + " birthday"
      : style;
  };
  return (
    <div className="board" data-theme={theme}>
      <main inert={!!zoom}>
        <section>
          <header>
            <nav>
              <button
                aria-label="Previous month"
                onClick={() => setMonth(new Date(y, m - 1, 1))}
              >
                <ChevronLeft />
              </button>
              <button className="today" onClick={() => setMonth(today)}>
                Today
              </button>
              <button
                aria-label="Next month"
                onClick={() => setMonth(new Date(y, m + 1, 1))}
              >
                <ChevronRight />
              </button>
            </nav>
            <h1>
              <Flourish theme={theme} />
              <div>
                {party && (
                  <div className="party-title">Kyla’s Birthday Bash!</div>
                )}
                {month.toLocaleString("en-US", { month: "long" })}{" "}
                <span>{y}</span>
              </div>
              <Flourish theme={theme} right />
            </h1>
            <div className="board-actions">
              <ThemePicker theme={theme} choose={setTheme} />
              <CalendarSync onRefresh={refresh} />
            </div>
          </header>
          <div className="week">
            {"Sunday Monday Tuesday Wednesday Thursday Friday Saturday"
              .split(" ")
              .map((day) => (
                <div key={day}>{day}</div>
              ))}
          </div>
          <div
            className={"grid " + (overlay ? "overlay" : "")}
            style={{ gridTemplateRows: `repeat(${rows},1fr)` }}
          >
            {Array.from({ length: rows * 7 }, (_, i) => {
              const d = new Date(y, m, i - offset + 1),
                id = key(d);
              return (
                <div className="tile" key={id}>
                  <Ink id={id} {...ink} disabled />
                  <TileButton
                    date={d}
                    events={events[id]}
                    disabled={overlay}
                    selected={selected === id}
                    select={() => tapDate(d)}
                    open={() => setZoom(d)}
                    className={dateStyle(d)}
                  />
                </div>
              );
            })}
            <Ink
              id={"month-" + key(month).slice(0, 7)}
              {...ink}
              disabled={!overlay}
            />
          </div>
        </section>
        <aside>
          {["Upcoming Dates", "Emergency Numbers"].map((label, i) => (
            <article key={label}>
              <h2>
                {i ? <Phone /> : <Star />}
                {label}
              </h2>
              <div className="paper">
                {Array.from({ length: i ? 4 : 20 }, (_, row) => {
                  const id = (i ? "emergency" : "upcoming") + "-" + row;
                  const name = label + " · Line " + (row + 1);
                  function edit() {
                    const area = document.querySelector<HTMLCanvasElement>(
                      `[data-layer="${id}"]`,
                    )!;
                    setZoom({
                      id,
                      label: name,
                      ratio: area.clientWidth / area.clientHeight,
                    });
                  }
                  return (
                    <div className="line" key={id}>
                      <Ink id={id} {...ink} disabled />
                      <TileButton
                        label={name}
                        disabled={false}
                        selected={selected === id}
                        select={() =>
                          selected === id ? edit() : setSelected(id)
                        }
                        open={edit}
                      />
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </aside>
      </main>
      {zoom && (
        <div className="shade">
          <div
            className={zoom instanceof Date ? "detail" : "detail line-editor"}
            style={{
              aspectRatio:
                zoom instanceof Date
                  ? (0.73 * innerWidth) / 7 / ((0.745 * innerHeight) / rows)
                  : zoom.ratio,
            }}
          >
            {agenda && (
              <DayEvents
                entries={agenda}
                expanded
                onEdit={setEditingAppleEvent}
              />
            )}
            <h2>
              {zoom instanceof Date
                ? zoom.toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })
                : zoom.label}
              {zoom instanceof Date && <MakeEvent date={key(zoom)} refresh={refresh}/>}
              <button className="done" onClick={() => setZoom(undefined)}>
                <Check /> Done
              </button>
            </h2>
            <Ink
              id={zoom instanceof Date ? key(zoom) : zoom.id}
              {...ink}
              onWriting={() => { lastWriting.current = performance.now(); }}
              scale={2}
            />
            {zoom instanceof Date && (
              <span
                aria-hidden="true"
                className={`day-number ${dateStyle(zoom)}`}
              >
                {zoom.getDate()}
              </span>
            )}
          </div>
        </div>
      )}
      {editingAppleEvent !== undefined && (
        <EditAppleEvent
          id={editingAppleEvent}
          close={() => setEditingAppleEvent(undefined)}
          refresh={refresh}
        />
      )}
      <Stickers
        key={key(month).slice(0, 7)}
        month={key(month).slice(0, 7)}
        hidden={!!zoom}
        overlay={overlay}
      />
      <footer>
        {open ? (
          <div className="tools">
            {colors.map((c, i) => (
              <button
                key={c}
                aria-label={names[i]}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
              >
                <i style={{ backgroundColor: c }} />
              </button>
            ))}
            <b />
            {[2, 4, 8].map((n) => (
              <button
                key={n}
                aria-label={"Width " + n}
                aria-pressed={size === n && !!color}
                onClick={() => {
                  setSize(n);
                  if (!color) setColor(colors[0]);
                }}
              >
                <em style={{ width: (n + 2) / 10 + "vw" }} />
              </button>
            ))}
            <b />
            <button
              aria-label="Eraser"
              aria-pressed={!color}
              onClick={() => setColor(color ? "" : colors[0])}
            >
              <Eraser />
            </button>
            <button
              aria-label="Undo"
              disabled={!state.undo}
              onClick={() => historyStep()}
            >
              <Undo2 />
            </button>
            <button
              aria-label="Redo"
              disabled={!state.redo}
              onClick={() => historyStep(true)}
            >
              <Redo2 />
            </button>
            {!zoom && (
              <>
                <b />
                <button
                  className="mode"
                  aria-label="Month overlay"
                  aria-pressed={overlay}
                  onClick={() => setOverlay(!overlay)}
                >
                  <Layers />
                  {overlay ? "Month" : "Day"}
                </button>
              </>
            )}
            <b />
            <button aria-label="Hide tools" onClick={() => setOpen(false)}>
              <ChevronDown />
            </button>
          </div>
        ) : (
          <button
            className="tools"
            aria-label="Show tools"
            onClick={() => setOpen(true)}
          >
            <PenLine />
            {overlay && !zoom ? "Month" : ""}
          </button>
        )}
        <small>{state.warning}</small>
        {failed && <span role="status" className="events-error">Events unavailable</span>}
        <AssistantBoundary><Assistant /></AssistantBoundary>
        <ChatLauncher />
        <button
          className="fullscreen"
          aria-label="Fullscreen"
          onClick={() =>
            full
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen()
          }
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </footer>
    </div>
  );
}
const texture = document.createElement("canvas");
texture.width = texture.height = 480;
const ctx = texture.getContext("2d")!,
  pixels = ctx.createImageData(480, 480);
for (let i = 0; i < pixels.data.length; i += 4) {
  const v = Math.random() * 255;
  pixels.data.set([v, v, v, Math.random() * 23], i);
}
ctx.putImageData(pixels, 0, 0);
document.body.style.setProperty("--grain", "url(" + texture.toDataURL() + ")");
const root = createRoot(document.getElementById("root")!);
load()
  .then(() => root.render(<Board />))
  .catch(() =>
    root.render(
      <button onClick={() => location.reload()}>
        Couldn’t load the board. Tap to retry.
      </button>,
    ),
  );

if (new URLSearchParams(location.search).has("input")) {
  const status = document.createElement("output");
  status.style.cssText =
    "position:fixed;bottom:0;left:0;z-index:20;background:black;color:white;font:16px monospace;pointer-events:none;padding:6px";
  document.body.append(status);
  const counts: Record<string, number> = {};
  function report(e?: Event) {
    if (e) {
      if (
        e instanceof PointerEvent &&
        e.type === "pointermove" &&
        !e.buttons &&
        e.pointerType === "mouse"
      )
        return;
      const key =
        (e instanceof PointerEvent ? e.pointerType + " " : "") + e.type;
      counts[key] = (counts[key] || 0) + 1;
    }
    status.textContent =
      "Touch capacity " +
      navigator.maxTouchPoints +
      " | " +
      Object.entries(counts)
        .map(([name, n]) => name + " " + n)
        .join(" · ");
  }
  report();
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "touchstart",
    "touchmove",
    "touchcancel",
  ])
    window.addEventListener(type, report, { capture: true, passive: true });
}
