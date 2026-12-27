import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { TouchKeys, typeKey } from "./TouchKeys";
import "./make-event.css";

type AppleEvent = {
  id: number;
  title: string;
  time_zone: string;
  all_day: boolean;
  starts_at: string;
  ends_at: string;
  apple_edit: {
    state: "pending" | "sent" | "conflict";
    error: string | null;
    remote: AppleEvent | null;
  } | null;
};
type Props = { id: number; close: () => void; refresh: () => void };

function shiftDate(value: string, offset: number) {
  const date = new Date(value + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function request(id: number) {
  return fetch("/api/calendar/events/" + id, {
    headers: { "Cache-Control": "no-store" },
  }).then(async (response) => {
    const event = await response.json();
    if (!response.ok) throw Error(event.error || "Couldn’t load this event.");
    return event as AppleEvent;
  });
}

async function update(id: number, action: string, values: object = {}) {
  const response = await fetch("/api/calendar/apple-events/" + id, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Board-Action": "apple-edit",
    },
    body: JSON.stringify({ action, ...values }),
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

export function EditAppleEvent({ id, close, refresh }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const [event, setEvent] = useState<AppleEvent>();
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    modal.current?.showModal();
    let active = true;
    request(id)
      .then((item) => {
        if (!active) return;
        setEvent(item);
        setTitle(item.title);
        setStartsAt(item.starts_at.slice(0, item.all_day ? 10 : 16));
        setEndsAt(
          item.all_day
            ? shiftDate(item.ends_at, -1)
            : item.ends_at.slice(0, 16),
        );
      })
      .catch((cause) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "Couldn’t load event.");
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function submit(action: string) {
    if (!event || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const values =
        action === "save"
          ? {
              title,
              starts_at: event.all_day ? startsAt : startsAt + ":00",
              ends_at: event.all_day
                ? shiftDate(endsAt, 1)
                : endsAt + ":00",
            }
          : {};
      const { response, data } = await update(id, action, values);
      if (data?.state === "conflict") {
        setEvent((current) =>
          current
            ? {
                ...current,
                apple_edit: {
                  state: "conflict",
                  error: data.error ?? null,
                  remote: data.remote ?? current.apple_edit?.remote ?? null,
                },
              }
            : current,
        );
      }
      if (!response.ok && response.status !== 202)
        throw Error(data?.error || "Apple Calendar did not confirm the edit.");
      if (data.state === "sent") {
        setEvent((current) =>
          current           ? {
              ...current,
              apple_edit: { state: "sent", error: null, remote: null },
            } : current,
        );
        setMessage("Changes sent to Apple Calendar.");
        refresh();
      } else if (data.state === "pending") {
        setEvent((current) =>
          current           ? {
              ...current,
              apple_edit: {
                state: "pending",
                error: data.error,
                remote: null,
              },
            } : current,
        );
        setMessage("Saved on the board. Apple Calendar has not confirmed yet.");
        refresh();
      } else if (data.state === "discarded") {
        refresh();
        close();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Apple update failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!event)
    return createPortal(
      <dialog
        ref={modal}
        className="themes apple-edit"
        aria-label="Edit Apple event"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div>
          <button className="close-theme" aria-label="Close event" onClick={close}>
            <X />
          </button>
          <div role="alert">{error || "Loading event…"}</div>
        </div>
      </dialog>,
      document.body,
    );

  const conflict = event.apple_edit?.state === "conflict";
  const appleDeleted =
    conflict &&
    !event.apple_edit?.remote &&
    [
      "This event is no longer present in Apple Calendar.",
      "Apple event no longer exists",
    ].includes(event.apple_edit?.error ?? "");
  return createPortal(
    <dialog
      ref={modal}
      className="themes apple-edit"
      aria-label="Edit Apple event"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div>
        <button
          className="close-theme"
          aria-label="Close event"
          disabled={busy}
          onClick={close}
        >
          <X />
        </button>
        <h2>Edit event</h2>
        {conflict && (
          <div role="alert">
            {appleDeleted
              ? "This event no longer exists in Apple Calendar. Accepting Apple's version will remove it from the board."
              : event.apple_edit?.remote
                ? "Apple Calendar has a different version of this event. Choose which version to keep."
                : "Sync Apple Calendar to load the current version before resolving this conflict."}
          </div>
        )}
        <label>
          Title
          <input
            ref={titleField}
            inputMode="none"
            maxLength={160}
            value={title}
            disabled={busy || conflict}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Start {event.all_day ? "date" : "time"}
          <input
            type={event.all_day ? "date" : "datetime-local"}
            value={startsAt}
            disabled={busy || conflict}
            onChange={(e) => setStartsAt(e.target.value)}
          />
        </label>
        <label>
          {event.all_day ? "Last day" : "End time"}
          <input
            type={event.all_day ? "date" : "datetime-local"}
            value={endsAt}
            disabled={busy || conflict}
            onChange={(e) => setEndsAt(e.target.value)}
          />
        </label>
        <p>Event time zone: {event.time_zone}</p>
        {event.apple_edit?.state === "pending" && (
          <p role="status">
            {event.apple_edit.error || "Waiting for Apple Calendar confirmation."}
          </p>
        )}
        {event.apple_edit?.state === "sent" && (
          <p role="status">Changes sent to Apple Calendar.</p>
        )}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="apple-edit-actions">
          {conflict ? (
            appleDeleted ? (
              <button disabled={busy} onClick={() => void submit("use-apple")}>
                Accept Apple deletion
              </button>
            ) : (
              <>
                <button
                  disabled={busy || !event.apple_edit?.remote}
                  onClick={() => void submit("use-apple")}
                >
                  Use Apple version
                </button>
                <button
                  disabled={busy || !event.apple_edit?.remote}
                  onClick={() => void submit("keep-mine")}
                >
                  {busy ? "Sending…" : "Keep my edit"}
                </button>
              </>
            )
          ) : event.apple_edit?.state === "pending" ? (
            <>
              <button disabled={busy} onClick={() => void submit("retry")}>
                {busy ? "Sending…" : "Retry Apple"}
              </button>
              <button disabled={busy || !title.trim()} onClick={() => void submit("save")}>
                Save changes
              </button>
            </>
          ) : (
            <button disabled={busy || !title.trim()} onClick={() => void submit("save")}>
              {busy ? "Saving…" : "Save to Apple"}
            </button>
          )}
          <button disabled={busy} onClick={close}>
            <Check /> Done
          </button>
        </div>
        {!conflict && (
          <TouchKeys
            press={(key) => typeKey(titleField.current, key, setTitle)}
            disabled={busy}
          />
        )}
      </div>
    </dialog>,
    document.body,
  );
}
