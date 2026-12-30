import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
type Point = [number, number];
export type Stroke = {
  id?: string;
  color: string;
  width: number;
  points: Point[];
};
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
  // Keep old full-panel vectors intact. Each row clips its own copy of
  // intersecting strokes until that row has been saved independently.
  for (const [panel, rows] of [
    ["upcoming", 8],
    ["emergency", 4],
  ] as const) {
    const old = layers[panel];
    if (!old) continue;
    for (let row = 0; row < rows; row++) {
      const id = panel + "-" + row;
      if (layers[id]) continue;
      layers[id] = old
        .filter((s) => {
          const margin = s.width * 4;
          return (
            s.points.some(([, y]) => y * rows >= row - margin * rows) &&
            s.points.some(([, y]) => y * rows <= row + 1 + margin * rows)
          );
        })
        .map((s) => ({
          ...s,
          points: s.points.map(([x, y]): Point => [x, y * rows - row]),
        }));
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
const active = new Map<number | string, Edit>();
export function paint(c: HTMLCanvasElement, s: Stroke, start = 0) {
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
  onWriting,
}: {
  id: string;
  color: string;
  size: number;
  disabled?: boolean;
  scale?: number;
  onWriting?: () => void;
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
  function draw(
    pointer: number | string,
    samples: readonly { clientX: number; clientY: number }[],
    first = false,
  ) {
    const c = ref.current!,
      r = c.getBoundingClientRect();
    if (first) {
      active.set(pointer, {
        id,
        stroke: {
          id: color && /^\d{4}-/.test(id) ? crypto.randomUUID() : undefined,
          color,
          width:
            ((((color ? size : Math.max(20, size * 4)) * innerWidth) / 1920) *
              scale) /
            r.width,
          points: [],
        },
      });
    }
    const edit = active.get(pointer);
    if (!edit || edit.id !== id) return;
    const s = edit.stroke,
      start = Math.max(0, s.points.length - 1);
    for (const p of samples) {
      s.points.push([
        +((p.clientX - r.left) / r.width).toFixed(5),
        +((p.clientY - r.top) / r.height).toFixed(5),
      ]);
    }
    // Both touch and pointer streams reach here. Ignore taps and sensor jitter.
    if (onWriting && !first) {
      const [x, y] = s.points[0];
      const [u, v] = s.points[s.points.length - 1];
      if (Math.hypot((u - x) * r.width, (v - y) * r.height) >= 6)
        onWriting();
    }
    paint(c, s, start);
  }
  function finish(pointer: number | string) {
    const edit = active.get(pointer);
    if (!edit || edit.id !== id) return;
    active.delete(pointer);
    (layers[edit.id] ??= []).push(edit.stroke);
    past.push(edit);
    future.length = 0;
    refresh(edit.id);
    save(edit.id);
  }
  // Chromium can emit both event families for one finger. Use only one
  // stream per contact, keeping Pointer Events for pens and mice.
  // Detect the stream actually delivered, not advertised browser support.
  const fingers = useRef(new Set<number>());
  function endPointer(e: React.PointerEvent<HTMLCanvasElement>) {
    fingers.current.delete(e.pointerId);
    finish(e.pointerId);
  }
  useLayoutEffect(() => {
    if (disabled) return;
    const c = ref.current!;
    function touch(e: TouchEvent) {
      if (e.cancelable) e.preventDefault();
      // Chromium dispatches pointerdown before its matching touchstart.
      if (e.type === "touchstart" && fingers.current.size) return;
      for (const point of Array.from(e.changedTouches)) {
        if (point.target !== c) continue;
        const key = "finger:" + point.identifier;
        if (e.type === "touchend" || e.type === "touchcancel") finish(key);
        else draw(key, [point], e.type === "touchstart");
      }
    }
    const types = [
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
    ] as const;
    for (const type of types)
      c.addEventListener(type, touch, { passive: false });
    return () => {
      for (const type of types) c.removeEventListener(type, touch);
    };
  }, [id, disabled, color, size, scale]);
  function pointer(e: React.PointerEvent<HTMLCanvasElement>, first = false) {
    if (disabled) return;
    if (first) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.pointerType === "touch") fingers.current.add(e.pointerId);
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Some input drivers release capture before the event is delivered.
      }
    }
    const samples = e.nativeEvent.getCoalescedEvents?.();
    draw(e.pointerId, samples?.length ? samples : [e], first);
  }
  return (
    <canvas
      ref={ref}
      data-layer={id}
      style={{ pointerEvents: disabled ? "none" : "auto" }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => pointer(e, true)}
      onPointerMove={(e) => pointer(e)}
      onLostPointerCapture={endPointer}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
    />
  );
}

// Assign identities to legacy ink only when the date editor needs them.
export function noteInk(date: string) {
  const strokes = layers[date] ?? [];
  if (strokes.some((s) => s.color && !s.id)) {
    for (const s of strokes) if (s.color) s.id ??= crypto.randomUUID();
    save(date);
  }
  return strokes.slice();
}

export async function reconcileInk(signal: AbortSignal) {
  const res = await fetch("/api/board/deleted-ink", { signal });
  if (!res.ok) throw Error();
  const deleted: { tile_date: string; stroke_id: string }[] = await res.json();
  if (signal.aborted || !deleted.length) return;
  const ids = new Map<string, Set<string>>();
  for (const row of deleted) {
    if (!ids.has(row.tile_date)) ids.set(row.tile_date, new Set());
    ids.get(row.tile_date)!.add(row.stroke_id);
  }
  for (const stack of [past, future]) {
    for (let i = stack.length - 1; i >= 0; i--) {
      const { id, stroke } = stack[i];
      if (stroke.id && ids.get(id)?.has(stroke.id)) stack.splice(i, 1);
    }
  }
  for (const [date, removed] of ids) {
    if (!layers[date]) continue;
    layers[date] = layers[date].filter((s) => !s.id || !removed.has(s.id));
    refresh(date);
  }
  announce();
}
