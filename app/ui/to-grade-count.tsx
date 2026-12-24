"use client";

import { useEffect, useSyncExternalStore } from "react";

/** How many wait to be graded, in a small round label: "26", read out as "26 to grade". `what`: something else it counts. */
export function ToGradeCount({ count, what = "to grade" }: { count: number | undefined; what?: string }) {
  if (!count) return null;
  return (
    <span className="to-grade-count" data-testid="to-grade-count">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only"> ({count} {what})</span>
    </span>
  );
}

// The menu stays as it is while you go from page to page, so its counts would
// be from the first page. Each teacher page hands it the ones it just read.
let latest: Record<string, number> | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

export function ShareToGrade({ byClass }: { byClass: Record<string, number> }) {
  useEffect(() => {
    latest = byClass;
    listeners.forEach((f) => f());
  }, [byClass]);
  return null;
}

/** The newest counts by class; until a page has shared some, the ones the menu came with. */
export function useToGrade(fromServer: Record<string, number>): Record<string, number> {
  return useSyncExternalStore(subscribe, () => latest, () => null) ?? fromServer;
}
