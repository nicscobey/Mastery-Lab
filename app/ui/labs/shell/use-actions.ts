"use client";

import { useEffect, useRef, useState } from "react";
import { picks } from "./pick-store";

/** When a hand action's change happens, and when the hand is free again (seconds from its start, at full length). */
export type ActionTimes = { commit: number; end: number };

/** How much faster an action plays after the first time (docs/labs/unified-lab-ux.md, "Practise once, then speed up"). */
export const REPEAT_SPEED = 1.6;

/**
 * The right hand's bench actions, one at a time, in any lab: the motion
 * plays, and the change in the lab happens when the hand does it (`commit`
 * at its time), with any `steps` along the way. The first time each kind
 * plays in full; repeats play faster (`speed` on the action: the lab's
 * animation reads it). While one plays, the hand is `busy`; a click then is
 * kept (`later`) and tried again once the hand is free, so nothing the
 * student clicks is lost. `stop` drops whatever's playing or waiting (a
 * jump, a restart).
 */
export function useHandActions<Kind extends string, Extra extends object = object>(times: Record<Kind, ActionTimes>) {
  const [action, setAction] = useState<({ kind: Kind; startedAt: number; speed: number } & Partial<Extra>) | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  const played = useRef(new Set<Kind>());
  const waiting = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      picks.setBusy(false);
    },
    [],
  );
  const run = (kind: Kind, commit: () => void, extra: Partial<Extra> = {}, steps: [number, () => void][] = []) => {
    if (busy.current) return;
    busy.current = true;
    picks.setBusy(true);
    const speed = played.current.has(kind) ? REPEAT_SPEED : 1;
    played.current.add(kind);
    setAction({ kind, startedAt: performance.now(), speed, ...extra });
    const t = times[kind];
    const at = (s: number, f: () => void) => timers.current.push(window.setTimeout(f, (s / speed) * 1000));
    at(t.commit, commit);
    for (const [s, f] of steps) at(s, f);
    at(t.end, () => {
      busy.current = false;
      picks.setBusy(false);
      setAction(null);
      const next = waiting.current;
      waiting.current = null;
      next?.();
    });
  };
  /** A click while the hand is busy: tried again once it's free (the latest click wins). */
  const later = (retry: () => void) => {
    waiting.current = retry;
  };
  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    busy.current = false;
    picks.setBusy(false);
    waiting.current = null;
    setAction(null);
  };
  return { action, busy, run, later, stop };
}
