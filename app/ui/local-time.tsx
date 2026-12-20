"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False during the server render and hydration, true afterwards. */
export function useInBrowser() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** About the width of the real date (never seen). By hand, not Intl: the server's and the browser's must be the same. */
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function utcText(d: Date, monthDay: boolean, dateOnly: boolean, weekday = false): string {
  const day = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  if (weekday) return `${DAYS[d.getUTCDay()]}, ${day}`;
  if (monthDay) return day;
  const date = `${day}, ${d.getUTCFullYear()}`;
  if (dateOnly) return date;
  return `${date}, ${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${d.getUTCHours() < 12 ? "AM" : "PM"}`;
}

/**
 * A date and time in the viewer's own time zone. The server doesn't know the
 * viewer's zone, so the server render leaves a blank space the width of the
 * date, and the browser fills in the local time after hydration (no mismatch,
 * and no line that wraps only once the date is in: docs/review/lost-clicks.md).
 * Digits are all one width, so the UTC stand-in ("Dec 20") takes the same
 * space as the local date ("Dec 19") on the evening the two differ.
 */
export function LocalTime({
  value,
  dateOnly = false,
  monthDay = false,
  weekday = false,
}: {
  value: string;
  dateOnly?: boolean;
  /** Just the month and day: "Dec 12". */
  monthDay?: boolean;
  /** The day of the week, month and day: "Mon, Jan 12". */
  weekday?: boolean;
}) {
  const inBrowser = useInBrowser();
  const date = new Date(value);
  if (!inBrowser) {
    return (
      <time dateTime={value} data-waiting="" className="tabular-nums">
        <span aria-hidden="true" className="invisible">
          {utcText(date, monthDay, dateOnly, weekday)}
        </span>
      </time>
    );
  }
  const text = new Intl.DateTimeFormat(
    undefined,
    weekday
      ? { weekday: "short", month: "short", day: "numeric" }
      : monthDay
        ? { month: "short", day: "numeric" }
      : dateOnly
        ? { dateStyle: "medium" }
        : { dateStyle: "medium", timeStyle: "short" },
  ).format(date);
  // Same-width digits: the stand-in above and the real date take the same room.
  return (
    <time dateTime={value} className="tabular-nums">
      {text}
    </time>
  );
}

/** Converts a datetime-local input value (viewer's zone) to an ISO string. */
export function localInputToIso(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** Converts an ISO timestamp to a datetime-local input value in the viewer's zone. */
export function isoToLocalInput(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
