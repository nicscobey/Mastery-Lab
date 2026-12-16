"use client";

import { useEffect, useRef, useState } from "react";

/** When a hand action's change happens, and when the hand is free again (seconds from its start). */
export type ActionTimes = { commit: number; end: number };

/**
 * The right hand's bench actions, one at a time, in any lab: the motion
 * plays, and the change in the lab happens when the hand does it (`commit`
 * at its time), with any `steps` along the way. While one plays, the hand is
 * `busy`. `stop` drops whatever's playing (a jump, a restart).
 */
export function useHandActions<Kind extends string, Extra extends object = object>(times: Record<Kind, ActionTimes>) {
  const [action, setAction] = useState<({ kind: Kind; startedAt: number } & Partial<Extra>) | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const run = (kind: Kind, commit: () => void, extra: Partial<Extra> = {}, steps: [number, () => void][] = []) => {
    if (busy.current) return;
    busy.current = true;
    setAction({ kind, startedAt: performance.now(), ...extra });
    const t = times[kind];
    const at = (s: number, f: () => void) => timers.current.push(window.setTimeout(f, s * 1000));
    at(t.commit, commit);
    for (const [s, f] of steps) at(s, f);
    at(t.end, () => {
      busy.current = false;
      setAction(null);
    });
  };
  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    busy.current = false;
    setAction(null);
  };
  return { action, busy, run, stop };
}
