import { reconcileInk } from "./ink";
import { useEffect, useState } from "react";

export type Entry = { time: string; title: string; event_id?: number };
type Days = Record<string, Entry[]>;

export function useEvents(from: string) {
  const [events, setEvents] = useState<Days>({});
  const [failed, setFailed] = useState(false);
  const [revision, bump] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function load() {
      let interval = 300000;
      try {
        const response = await fetch("/api/board/events?from=" + from, {
          signal,
        });
        if (!response.ok) throw Error();
        const data = await response.json();
        await reconcileInk(signal);
        if (!signal.aborted) {
          setEvents(data);
          setFailed(false);
        }
      } catch {
        interval = 5000;
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) timer = window.setTimeout(load, interval);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [from, revision]);
  return { events, failed, refresh: () => bump((n) => n + 1) };
}

function label(time: string) {
  if (!time) return "All day";
  if (time === "ongoing") return "Ongoing";
  const hour = Number(time.slice(0, 2));
  return (hour % 12 || 12) + time.slice(2) + (hour < 12 ? "am" : "pm");
}

export function DayEvents({
  entries,
  expanded = false,
  onEdit,
}: {
  entries: Entry[];
  expanded?: boolean;
  onEdit?: (id: number) => void;
}) {
  if (expanded)
    return (
      <div className="day-agenda" role="region" aria-label="Events">
        {entries.map(({ time, title, event_id }, i) => (
          <div key={event_id ?? i}>
            <span>{label(time)}</span>
            {event_id && onEdit ? (
              <button
                aria-label={"Edit " + title}
                onClick={() => onEdit(event_id)}
              >
                {title}
              </button>
            ) : (
              title
            )}
          </div>
        ))}
      </div>
    );
  return (
    <span className="day-events">
      {entries.slice(0, 2).map(({ time, title }, i) => (
        <span key={i}>
          {time && <em>{label(time).replace(":00", "")} </em>}
          {title}
        </span>
      ))}
      {entries.length > 2 && <span>+{entries.length - 2} more</span>}
    </span>
  );
}
