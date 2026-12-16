import { useRef, useSyncExternalStore } from "react";

// Fast-changing lab numbers (liquid running out, a timer) kept outside
// React: setting one doesn't redraw the lab page. Only what subscribes to it
// with `useLive` redraws, and only when what it picks changes; anything that
// reads it every frame (the camera, a mesh) calls `get()` there instead.
// (docs/labs/unified-lab-ux.md, "Making the labs smoother": redraws.)

export type Live<T> = { get(): T; subscribe(listener: () => void): () => void };
export type LiveStore<T> = Live<T> & { set(next: T | ((now: T) => T)): void };

export function liveStore<T>(initial: T): LiveStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      const v = typeof next === "function" ? (next as (now: T) => T)(value) : next;
      if (Object.is(v, value)) return;
      value = v;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

/**
 * A view of a live store: `map` of its value, worked out once per value (so
 * the same value always gives the same object, as React needs).
 */
export function mapLive<T, U>(source: Live<T>, map: (v: T) => U): Live<U> {
  let last: { v: T; u: U } | null = null;
  return {
    get() {
      const v = source.get();
      if (!last || !Object.is(last.v, v)) last = { v, u: map(v) };
      return last.u;
    },
    subscribe: source.subscribe,
  };
}

/** Shallow equality, for a picked object of plain values. */
export function shallowEqual<U>(a: U, b: U): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a) as (keyof U)[];
  return ka.length === Object.keys(b).length && ka.every((k) => Object.is(a[k], b[k]));
}

/**
 * The part of a live store a component shows: it redraws only when `pick`
 * gives something new (by `equal`, `Object.is` unless given).
 */
export function useLive<T, U>(source: Live<T>, pick: (v: T) => U, equal: (a: U, b: U) => boolean = Object.is): U {
  const last = useRef<{ v: T; pick: (v: T) => U; u: U } | null>(null);
  const get = () => {
    const v = source.get();
    const was = last.current;
    if (was && Object.is(was.v, v) && was.pick === pick) return was.u;
    const u = pick(v);
    last.current = { v, pick, u: was && equal(was.u, u) ? was.u : u };
    return last.current.u;
  };
  return useSyncExternalStore(source.subscribe, get, get);
}
