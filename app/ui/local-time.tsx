"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False during the server render and hydration, true afterwards. */
export function useInBrowser() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/**
 * A date and time in the viewer's own time zone. The server doesn't know the
 * viewer's zone, so the server render shows a neutral placeholder and the
 * browser fills in the local time after hydration (no mismatch).
 */
export function LocalTime({
  value,
  dateOnly = false,
  monthDay = false,
}: {
  value: string;
  dateOnly?: boolean;
  /** Just the month and day: "Dec 12". */
  monthDay?: boolean;
}) {
  const inBrowser = useInBrowser();
  const date = new Date(value);
  const text = inBrowser
    ? new Intl.DateTimeFormat(
        undefined,
        monthDay
          ? { month: "short", day: "numeric" }
          : dateOnly
            ? { dateStyle: "medium" }
            : { dateStyle: "medium", timeStyle: "short" },
      ).format(date)
    : "…";
  return <time dateTime={value}>{text}</time>;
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
