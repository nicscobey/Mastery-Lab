"use client";

import { useSyncExternalStore } from "react";

// The time, for words like "4 minutes ago" and "Now": it moves on by itself
// every half minute while something on the page uses it.

let now = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(f: () => void) {
  listeners.add(f);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(f);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** The viewer's time; null during the server render and hydration. */
export function useNow(): Date | null {
  const t = useSyncExternalStore(
    subscribe,
    () => (now ||= Date.now()),
    () => 0,
  );
  return t === 0 ? null : new Date(t);
}
