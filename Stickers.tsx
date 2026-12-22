import { useState, useRef, useEffect } from "react";
import { ShoppingBasket, Trash2, X } from "lucide-react";
import { sets, StickerArt } from "./StickerArt";
import "./stickers.css";

type Point = { x: number; y: number };
type Sticker = Point & { name: string; id: string };
type Drag = {
  pointer: number;
  item: Sticker;
  start: Point;
  offset: Point;
  existing: boolean;
  moved: boolean;
};
const endpoint = "/api/board/stickers/";
const groups = Object.keys(sets) as (keyof typeof sets)[];
const size = 0.036;

// Keep the complete latest edit locally until SQLite acknowledges it.
// Queue writes even when the user switches months during a save.
const pending = new Map<string, Promise<void>>();
function save(month: string, items: Sticker[]) {
  const body = JSON.stringify(items);
  const key = "stickers:" + month;
  try {
    localStorage.setItem(key, body);
  } catch {
    /* SQLite still available */
  }
  const previous = pending.get(month) ?? Promise.resolve();
  const write = previous
    .catch(() => {})
    .then(async () => {
      const res = await fetch(endpoint + month, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error();
      if (localStorage.getItem(key) === body) localStorage.removeItem(key);
    });
  pending.set(month, write);
  return write.finally(() => {
    if (pending.get(month) === write) pending.delete(month);
  });
}
function position(item: Point) {
  return { left: item.x * 100 + "%", top: item.y * 100 + "%" };
}
function allowed(point: Point) {
  const r = (innerWidth * size) / 2,
    x = point.x * innerWidth,
    y = point.y * innerHeight;
  if (x < r || x + r > innerWidth || y < r || y + r > innerHeight) return false;
  return !Array.from(
    document.querySelectorAll("nav,.theme-toggle,footer"),
  ).some((el) => {
    const box = el.getBoundingClientRect();
    return (
      x + r > box.left &&
      x - r < box.right &&
      y + r > box.top &&
      y - r < box.bottom
    );
  });
}
function point(e: React.PointerEvent) {
  return { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
}
export function Stickers({
  month,
  hidden,
  overlay,
}: {
  month: string;
  hidden: boolean;
  overlay: boolean;
}) {
  const [items, setItems] = useState<Sticker[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(groups[0]);
  const [picked, setPicked] = useState("");
  const [drag, setDrag] = useState<Drag>();
  const [overBin, setOverBin] = useState(false);
  const bin = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  function commit(next: Sticker[]) {
    setItems(next);
    save(month, next).then(
      () => setFailed(false),
      () => setFailed(true),
    );
  }
  useEffect(() => {
    let live = true;
    const retry = localStorage.getItem("stickers:" + month);
    if (retry) {
      commit(JSON.parse(retry));
      setLoaded(true);
    } else
      fetch(endpoint + month)
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((rows) => {
          if (live) {
            setItems(rows);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    return () => {
      live = false;
    };
  }, [month]);
  function close() {
    setDrag(undefined);
    setOpen(false);
    setPicked("");
    setOverBin(false);
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  function start(e: React.PointerEvent, name: string, existing?: Sticker) {
    if (drag || (e.pointerType === "mouse" && e.button !== 0) || !e.isPrimary)
      return;
    e.preventDefault();
    layer.current!.setPointerCapture(e.pointerId);
    const start = point(e);
    const item = existing ?? { ...start, name, id: crypto.randomUUID() };
    setDrag({
      pointer: e.pointerId,
      item,
      start,
      offset: { x: item.x - start.x, y: item.y - start.y },
      existing: !!existing,
      moved: false,
    });
  }
  function inBin(e: React.PointerEvent) {
    const box = bin.current?.getBoundingClientRect();
    return (
      !!box &&
      e.clientX >= box.left &&
      e.clientX <= box.right &&
      e.clientY >= box.top &&
      e.clientY <= box.bottom
    );
  }
  function move(e: React.PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const p = point(e);
    if (
      !drag.moved &&
      Math.hypot(
        (p.x - drag.start.x) * innerWidth,
        (p.y - drag.start.y) * innerHeight,
      ) < Math.max(9, innerWidth * 0.006)
    )
      return;
    setDrag({
      ...drag,
      moved: true,
      item: { ...drag.item, x: p.x + drag.offset.x, y: p.y + drag.offset.y },
    });
    setOverBin(inBin(e));
  }
  function finish(e: React.PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const p = point(e);
    const item = {
      ...drag.item,
      x: p.x + drag.offset.x,
      y: p.y + drag.offset.y,
    };
    const rest = items.filter((s) => s.id !== item.id);
    if (drag.existing && inBin(e)) {
      commit(rest);
      close();
      return;
    }
    if (!drag.moved && !drag.existing && !picked) {
      setPicked(item.name);
      setOpen(false);
      setDrag(undefined);
      return;
    }
    if ((drag.moved || picked) && allowed(item)) {
      commit([...rest, item]);
      close();
      return;
    }
    setDrag(undefined);
    setOverBin(false);
  }
  const moving = drag?.moved;
  return (
    <div
      className="stickers"
      hidden={hidden}
      ref={layer}
      style={{ "--stamp-size": size * 100 + "vw" } as React.CSSProperties}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={(e) => {
        if (e.pointerId === drag?.pointer) close();
      }}
      onLostPointerCapture={(e) => {
        if (drag?.pointer === e.pointerId) setDrag(undefined);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.id}
          className="stamp"
          style={position(item)}
          aria-label={"Move " + item.name}
          hidden={!!moving && drag.item.id === item.id}
          disabled={overlay}
          onPointerDown={(e) => start(e, item.name, item)}
        >
          <StickerArt name={item.name} />
        </button>
      ))}
      {picked && (
        <div className="placement" onPointerDown={(e) => start(e, picked)} />
      )}
      {open && (
        <div
          className="basket-backdrop"
          style={{ visibility: moving ? "hidden" : "visible" }}
          onClick={close}
        >
          <div
            className="basket"
            role="dialog"
            aria-label="Choose a sticker"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="basket-close"
              aria-label="Close basket"
              onClick={close}
            >
              <X />
            </button>
            <h2>Sticker basket</h2>
            <div className="categories">
              {groups.map((g) => (
                <button
                  key={g}
                  aria-pressed={g === group}
                  onClick={() => setGroup(g)}
                >
                  {g}
                </button>
              ))}
            </div>
            <div className="sticker-list">
              {Object.keys(sets[group]).map((name) => (
                <button
                  key={name}
                  aria-label={"Place " + name}
                  onPointerDown={(e) => start(e, name)}
                  onClick={(e) => {
                    if (e.detail === 0) {
                      setPicked(name);
                      setOpen(false);
                    }
                  }}
                >
                  <StickerArt name={name} />
                  {name}
                </button>
              ))}
            </div>
            <p>Drag a sticker onto the board, or tap it and then tap a spot.</p>
          </div>
        </div>
      )}
      {moving && (
        <div
          className={"stamp ghost " + (!allowed(drag.item) ? "blocked" : "")}
          style={position(drag.item)}
        >
          <StickerArt name={drag.item.name} />
        </div>
      )}
      {moving && drag.existing && (
        <div className={"sticker-bin " + (overBin ? "hot" : "")} ref={bin}>
          <Trash2 />
          Drop to remove
        </div>
      )}
      {!moving && (
        <button
          className="basket-toggle"
          aria-label={picked ? "Cancel placement" : "Sticker basket"}
          disabled={!loaded}
          onClick={() => (picked ? close() : setOpen(!open))}
        >
          {picked ? (
            <>
              <StickerArt name={picked} /> Cancel <X />
            </>
          ) : (
            <>
              <ShoppingBasket /> Stickers
            </>
          )}
        </button>
      )}
      {failed && (
        <button
          className="sticker-error"
          onClick={() => (loaded ? commit(items) : location.reload())}
        >
          Retry sticker {loaded ? "save" : "load"}
        </button>
      )}
    </div>
  );
}
