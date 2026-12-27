"use client";

import { CloseIcon } from "@/app/ui/pop-up";
import { askConfirm } from "@/app/ui/confirm";
import { useEffect, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { makeCalendarLink, turnOffCalendarLink } from "@/lib/student-home-actions";

// "Add to my calendar" (docs/due-days-design.md §5.5): a private link a
// calendar app subscribes to. Only the link's hash is stored, so the link is
// shown once, when it's made; "Make a new link" stops the old one.

export function CalendarFeed({
  feed,
  openRef,
}: {
  feed: { on: boolean; createdAt: string | null };
  /** Lets another button open this same dialog (the calendar view's "Add to my phone's calendar"). */
  openRef?: React.RefObject<(() => void) | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!openRef) return;
    openRef.current = () => {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.current?.showModal();
    };
    return () => {
      openRef.current = null;
    };
  }, [openRef]);
  const opener = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(feed.on);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  const make = () =>
    startTransition(async () => {
      setError(null);
      setCopied(false);
      const r = await makeCalendarLink();
      if (r.error || !r.token) {
        setError(r.error ?? "Could not make a link.");
        return;
      }
      setOn(true);
      setLink(`${window.location.origin}/cal/${r.token}.ics`);
    });
  const turnOff = async () => {
    if (!(await askConfirm({ message: "Turn off your calendar link? Calendars using it stop getting your due dates.", action: "Turn off" }))) return;
    startTransition(async () => {
      setError(null);
      const r = await turnOffCalendarLink();
      if (r.error) {
        setError(r.error);
        return;
      }
      setOn(false);
      setLink(null);
    });
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the link and copy it.");
    }
  };
  const webcal = link?.replace(/^https?:/, "webcal:") ?? "";

  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => {
          returnTo.current = null;
          dialog.current?.showModal();
        }}
        className={secondaryButtonClass}
        data-testid="add-to-calendar"
      >
        Add to my calendar
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="calendar-feed-title"
        onClose={() => (returnTo.current ?? opener.current)?.focus()}
        className="pop-up paper max-w-[560px]"
        data-testid="calendar-dialog"
      >
        <div className="bar pop-up-title">
          <h2 id="calendar-feed-title" className="min-w-0 text-xl font-bold sideways:text-base">
            Add to my calendar
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="pop-up-close">
            <CloseIcon />
          </button>
        </div>
        <div className="pop-up-body space-y-4">
          <p className="text-sm text-slate-600">
            Your quizzes, tests and homework due dates, in Google Calendar, Apple Calendar or any calendar app. The link is
            private to you: anyone with it can see your due dates, so don&rsquo;t share it.
          </p>

          {link ? (
            <div className="space-y-3">
              <label htmlFor="calendar-link" className="block text-sm font-medium text-slate-700">
                Your calendar link
              </label>
              <input
                id="calendar-link"
                readOnly
                value={link}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                data-testid="calendar-link"
              />
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}
                  target="_blank"
                  rel="noreferrer"
                  className={primaryButtonClass}
                >
                  Add to Google Calendar
                </a>
                <a href={webcal} className={secondaryButtonClass}>
                  Add to Apple Calendar
                </a>
                <button type="button" onClick={copy} className={secondaryButtonClass}>
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
              <p className="text-sm text-slate-500">
                This link is shown only now. If you lose it, make a new one. Calendars check for changes a few times a
                day, so a change can take a few hours to show.
              </p>
            </div>
          ) : on ? (
            <p className="text-sm text-slate-700" data-testid="calendar-on">
              Your calendar link is on
              {feed.createdAt ? ` (made ${new Date(feed.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : ""}.
              For your privacy it&rsquo;s shown only when it&rsquo;s made. To add it to another calendar, make a new link: the
              old one stops working.
            </p>
          ) : null}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

        </div>
        <div className="pop-up-strip">
            <div className="mr-auto flex flex-wrap gap-2">
              {!link && (
                <button type="button" onClick={make} disabled={pending} aria-busy={pending} className={on ? secondaryButtonClass : primaryButtonClass}>
                  {pending ? "Making…" : on ? "Make a new link" : "Make my calendar link"}
                </button>
              )}
              {link && (
                <button type="button" onClick={make} disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
                  {pending ? "Making…" : "Make a new link"}
                </button>
              )}
              {on && (
                <button
                  type="button"
                  onClick={turnOff}
                  disabled={pending} aria-busy={pending}
                  className="btn btn-remove"
                >
                  Turn off calendar link
                </button>
              )}
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButtonClass}>
              Close
            </button>
        </div>
      </dialog>
    </>
  );
}
