import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
type Point = [number, number];
type Stroke = { color: string; width: number; points: Point[] };
type Edit = { id: string; stroke: Stroke };
const layers: Record<string, Stroke[]> = {};
const past: Edit[] = [],
  future: Edit[] = [];
const dirty = new Set<string>(),
  listeners = new Set<() => void>();
let revision = 0,
  sending = false;
function announce() {
  revision++;
  listeners.forEach((fn) => fn());
}
export function useBoard() {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => revision,
  );
  return { undo: !!past.length, redo: !!future.length, warning };
}
let warning = "";
export async function load() {
  const response = await fetch("/api");
  if (!response.ok) throw Error();
  Object.assign(layers, await response.json());
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("pending:")) {
      const id = key.slice(8);
      layers[id] = JSON.parse(localStorage[key]);
      dirty.add(id);
    }
  }
  void flush();
}
async function flush() {
  if (sending) return;
  sending = true;
  try {
    for (const id of dirty) {
      const body = JSON.stringify(layers[id]);
      const res = await fetch("/api/" + id, {
        method: "PUT",
        body,
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error();
      if (body === JSON.stringify(layers[id])) {
        dirty.delete(id);
        localStorage.removeItem("pending:" + id);
      }
    }
    warning = "";
  } catch {
    warning = "Waiting to save";
  } finally {
    sending = false;
    if (dirty.size) setTimeout(flush, warning ? 2000 : 0);
    announce();
  }
}
function save(id: string) {
  dirty.add(id);
  try {
    localStorage.setItem("pending:" + id, JSON.stringify(layers[id]));
  } catch {
    warning = "Local backup unavailable";
  }
  announce();
  void flush();
}
export function historyStep(redo = false) {
  const edit = (redo ? future : past).pop();
  if (!edit) return;
  const { id, stroke } = edit;
  if (redo) layers[id].push(stroke);
  else layers[id].pop();
  (redo ? past : future).push(edit);
  refresh(id);
  save(id);
}
const views = new Map<HTMLCanvasElement, string>();
const active = new Map<number, Edit>();
function paint(c: HTMLCanvasElement, s: Stroke, start = 0) {
  const ctx = c.getContext("2d")!,
    w = c.width,
    h = c.height;
  ctx.globalCompositeOperation = s.color ? "source-over" : "destination-out";
  ctx.strokeStyle = s.color || "black";
  ctx.lineWidth = s.width * w;
  ctx.lineJoin = ctx.lineCap = "round";
  const [x, y] = s.points[start];
  ctx.beginPath();
  ctx.moveTo(x * w, y * h);
  if (s.points.length === 1) ctx.lineTo(x * w + 0.01, y * h);
  for (let i = start + 1; i < s.points.length; i++) {
    const p = s.points[i];
    ctx.lineTo(p[0] * w, p[1] * h);
  }
  ctx.stroke();
}
function refresh(id: string) {
  views.forEach((key, c) => {
    if (key !== id) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    layers[id]?.forEach((s) => paint(c, s));
    active.forEach((e) => {
      if (e.id === id) paint(c, e.stroke);
    });
  });
}
export function Ink({
  id,
  color,
  size,
  disabled = false,
  scale = 1,
}: {
  id: string;
  color: string;
  size: number;
  disabled?: boolean;
  scale?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current!;
    views.set(c, id);
    function resize() {
      c.width = Math.round(c.clientWidth * devicePixelRatio);
      c.height = Math.round(c.clientHeight * devicePixelRatio);
      refresh(id);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(c);
    resize();
    return () => {
      observer.disconnect();
      views.delete(c);
    };
  }, [id]);
  function draw(e: React.PointerEvent<HTMLCanvasElement>, first = false) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect();
    if (first) {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      active.set(e.pointerId, {
        id,
        stroke: {
          color,
          width:
            ((((color ? size : Math.max(20, size * 4)) * innerWidth) / 1920) *
              scale) /
            r.width,
          points: [],
        },
      });
    }
    const edit = active.get(e.pointerId);
    if (!edit || edit.id !== id) return;
    const s = edit.stroke,
      start = Math.max(0, s.points.length - 1);
    const events = e.nativeEvent.getCoalescedEvents?.() || [];
    for (const p of events.length ? events : [e]) {
      s.points.push([
        +((p.clientX - r.left) / r.width).toFixed(5),
        +((p.clientY - r.top) / r.height).toFixed(5),
      ]);
    }
    paint(c, s, start);
  }
  function finish(e: React.PointerEvent) {
    const edit = active.get(e.pointerId);
    if (!edit) return;
    active.delete(e.pointerId);
    (layers[edit.id] ??= []).push(edit.stroke);
    past.push(edit);
    future.length = 0;
    refresh(edit.id);
    save(edit.id);
  }
  return (
    <canvas
      ref={ref}
      data-layer={id}
      style={{ pointerEvents: disabled ? "none" : "auto" }}
      onPointerDown={(e) => draw(e, true)}
      onPointerMove={(e) => draw(e)}
      onLostPointerCapture={finish}
      onPointerUp={finish}
      onPointerCancel={finish}
    />
  );
}
