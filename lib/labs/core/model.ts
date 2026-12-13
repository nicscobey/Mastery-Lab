// A lab's model (docs/labs/lab-framework.md §7): pure, no React, no timers,
// no 3D. The 3D page asks `apply` first (so a refusal shows before any
// motion), plays the motion, and commits at the motion's commit mark.
// Golden runs (golden.ts) call the same `apply` and `tick` with no page.

/** An event for the attempt's log: its name and details (the log adds the order and time). */
export type ModelEvent = { type: string; detail: Record<string, unknown> };

/** An action that can't happen now, and why. Some refusals are logged (scoring counts them), so they carry events. */
export type Refused<Reason extends string = string> = { refused: Reason; events: ModelEvent[] };

export type Applied<State> = { state: State; events: ModelEvent[] };

export type LabModel<State, Action, Reason extends string = string, Controls = unknown> = {
  /** A discrete action (a verb). Either it happens, or it's refused with a reason. */
  apply(s: State, a: Action): Applied<State> | Refused<Reason>;
  /** Continuous things (§9a), like flow through an open stopcock: `dt` seconds pass with `controls` held. */
  tick(s: State, controls: Controls, dtSeconds: number): Applied<State>;
};

export const isRefused = <S, R extends string>(r: Applied<S> | Refused<R>): r is Refused<R> => "refused" in r;
