import { Check, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useRef, useState } from "react";

type Row = { calendar: string; ok: boolean; detail: string };
type Report = { title: string; rows?: Row[] };

function resultRow(result: Record<string, unknown>): Row {
  const { provider, name, ok, events, stage, error } = result ?? {};
  const calendar = [provider, name].join(" · ");
  if (typeof provider === "string" && typeof name === "string") {
    if (
      ok === true &&
      typeof events === "number" &&
      Number.isSafeInteger(events) &&
      events >= 0
    )
      return {
        calendar,
        ok,
        detail: `${events} event${events === 1 ? "" : "s"} imported`,
      };
    if (
      ok === false &&
      typeof error === "string" &&
      (stage === "discovery" || stage === "import")
    )
      return {
        calendar,
        ok,
        detail:
          (stage === "discovery" ? "Discovery failed" : "Import failed") +
          " — " +
          error,
      };
  }
  throw new Error("Invalid calendar result");
}

async function sync(): Promise<Report> {
  const response = await fetch("/api/calendar/sync", {
    method: "POST",
    headers: { "X-Board-Action": "sync" },
    mode: "same-origin",
    redirect: "error",
  });
  if (response.status === 409)
    return { title: "A sync is already running. Try again shortly." };
  if (response.status === 403)
    return {
      title: "Sync denied. Open the board on this device and try again.",
    };

  const data = await response.json().catch(() => null);
  if (response.status === 500 && typeof data?.error === "string" && data.error)
    return { title: "Sync failed — " + data.error };
  if (
    ((response.status === 200 && data?.ok === true) ||
      (response.status === 502 && data?.ok === false)) &&
    Array.isArray(data.results)
  ) {
    const rows: Row[] = data.results.map(resultRow);
    if (!rows.length && data.ok) return { title: "No calendars selected." };
    const count = rows.filter((row) => row.ok).length;
    if (rows.length && data.ok === (count === rows.length))
      return {
        title: count
          ? rows.length === 1
            ? "Calendar synced"
            : `${count} of ${rows.length} calendars synced`
          : "No calendars synced",
        rows,
      };
  }
  return {
    title: `Couldn't confirm sync (HTTP ${response.status}). Try again.`,
  };
}

export function CalendarSync({ onRefresh }: { onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report>();
  const button = useRef<HTMLButtonElement>(null);

  async function start() {
    setBusy(true);
    setReport(undefined);
    try {
      setReport(await sync());
    } catch {
      setReport({
        title: "Couldn’t confirm sync. Check the connection and try again.",
      });
    } finally {
      onRefresh();
      setBusy(false);
    }
  }

  return (
    <>
      <button
        ref={button}
        className="calendar-sync"
        aria-label="Sync calendars"
        aria-busy={busy}
        disabled={busy}
        onClick={start}
      >
        <RefreshCw aria-hidden="true" /> {busy ? "Syncing…" : "Sync calendars"}
      </button>
      <div className="sync-feedback">
        <div role="status" aria-atomic="true">
          {busy && (
            <span className="sync-announcement">Syncing calendars…</span>
          )}
          {report && (
            <>
              <div className="sync-title">{report.title}</div>
              {report.rows?.map(({ calendar, ok, detail }, i) => (
                <div className="sync-result" key={i}>
                  {ok ? (
                    <Check aria-hidden="true" />
                  ) : (
                    <TriangleAlert aria-hidden="true" />
                  )}
                  <div>
                    {calendar}
                    <div>{detail}</div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
        {report && (
          <button
            aria-label="Dismiss sync results"
            onClick={() => {
              setReport(undefined);
              button.current?.focus();
            }}
          >
            <X />
          </button>
        )}
      </div>
    </>
  );
}
