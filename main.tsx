import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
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
function Sprig() {
  return (
    <svg
      className="sprig"
      viewBox="0 0 145 75"
      fill="none"
      strokeLinecap="round"
      strokeWidth="2"
    >
      <g stroke="#93c9ae" transform="rotate(12 70 37)">
        <path d="M21 42Q64 23 122 46" />
        {[36, 54, 73, 92].map((x, i) => (
          <g
            key={x}
            transform={`translate(${x} ${34 + Math.abs(i - 1) * 2}) rotate(${i * 8 - 9})`}
          >
            <path
              d="M0 0Q-16 -2 -23 -17Q-8 -16 0 0L-17 -13M5 0Q-8 0 -16 19Q0 16 5 0L-10 14"
              fill="#79c6a533"
            />
          </g>
        ))}
      </g>
      <g fill="#f89080">
        {[
          [108, 38],
          [119, 34],
          [116, 46],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="5" />
        ))}
      </g>
      <path stroke="#ffdb74" d="M8 42v12m-6 -6h12M137 16v8m-4 -4h8" />
    </svg>
  );
}
function TileButton({
  date,
  label,
  disabled,
  selected,
  select,
  open,
  className,
}: {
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
        <span className={`day-number ${className}`}>{date.getDate()}</span>
      )}
      {selected && <strong>Tap to edit</strong>}
    </button>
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
  useEffect(() => setSelected(undefined), [month, overlay, zoom]);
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
  const ink = { color, size };
  const dateStyle = (d: Date) =>
    key(d) === key(today) ? "now" : d.getMonth() !== m ? "muted" : "";
  return (
    <>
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
              <Sprig />
              {month.toLocaleString("en-US", { month: "long" })}{" "}
              <span>{y}</span>
              <Sprig />
            </h1>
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
                    disabled={overlay}
                    selected={selected === id}
                    select={() =>
                      selected === id ? setZoom(d) : setSelected(id)
                    }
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
                {Array.from({ length: i ? 4 : 8 }, (_, row) => {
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
            <h2>
              {zoom instanceof Date
                ? zoom.toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })
                : zoom.label}
              <button className="done" onClick={() => setZoom(undefined)}>
                <Check /> Done
              </button>
            </h2>
            <Ink
              id={zoom instanceof Date ? key(zoom) : zoom.id}
              {...ink}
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
    </>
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
