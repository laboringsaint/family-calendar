import { useState, useEffect } from "react";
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
  X,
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
function Board() {
  const [today, setToday] = useState(new Date()),
    [month, setMonth] = useState(today);
  const [zoom, setZoom] = useState<Date>(),
    [overlay, setOverlay] = useState(false),
    [open, setOpen] = useState(true);
  const [color, setColor] = useState(colors[0]),
    [size, setSize] = useState(4),
    [full, setFull] = useState(false);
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
                  <Ink id={id} {...ink} disabled={overlay} />
                  <button
                    disabled={overlay}
                    aria-label={"Enlarge " + id}
                    className={
                      id === key(today)
                        ? "now"
                        : d.getMonth() !== m
                          ? "muted"
                          : ""
                    }
                    onClick={() => setZoom(d)}
                  >
                    {d.getDate()}
                  </button>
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
                <Ink id={i ? "emergency" : "upcoming"} {...ink} />
              </div>
            </article>
          ))}
        </aside>
      </main>
      {zoom && (
        <div className="shade">
          <div
            className="detail"
            style={{
              aspectRatio:
                (0.73 * innerWidth) / 7 / ((0.745 * innerHeight) / rows),
            }}
          >
            <h2>
              {zoom.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
              <button
                aria-label="Close date"
                onClick={() => setZoom(undefined)}
              >
                <X />
              </button>
            </h2>
            <Ink id={key(zoom)} {...ink} scale={2} />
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
