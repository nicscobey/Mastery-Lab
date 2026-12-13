import { isRefused, type LabModel, type ModelEvent } from "./model";

// Golden runs (docs/labs/lab-framework.md §13): a scripted run replayed
// through a lab's pure model, with no page and no 3D. The same runner works
// for every lab; each lab's runs live in lib/labs/<lab>/test/golden/ and
// end in an expected score (or, for free play, no score).

export type GoldenOptions<State> = {
  /** Seconds per tick while waiting (default 0.1). */
  dt?: number;
  /**
   * Called after every change, with the bench before and after and the
   * events it logged: a lab's guide watches here, and may log events of its
   * own (Salty's reactions). Returns those extra events.
   */
  after?: (before: State, now: State, events: ModelEvent[]) => ModelEvent[];
};

export type GoldenRun<State, Action, Reason extends string, Controls> = {
  readonly state: State;
  /** Everything logged, in order (refusals that log something included). */
  readonly events: ModelEvent[];
  /** Every refused action, in order. */
  readonly refusals: { action: Action; reason: Reason }[];
  /** Seconds passed. */
  readonly seconds: number;
  /** The student does something. Returns the refusal reason, or null if it happened. */
  act(a: Action): Reason | null;
  /** Like `act`, but the run fails if it's refused. */
  must(a: Action): void;
  /** Time passes with `controls` held, `seconds` at most, or until `until` holds. */
  wait(seconds: number, controls?: Controls, until?: (s: State) => boolean): void;
  /** Context from outside the model (say, the guided step Salty is on): no events, no `after`. */
  adjust(f: (s: State) => State): void;
};

export function goldenRun<State, Action, Reason extends string, Controls>(
  model: LabModel<State, Action, Reason, Controls>,
  initial: State,
  options: GoldenOptions<State> = {},
): GoldenRun<State, Action, Reason, Controls> {
  const dt = options.dt ?? 0.1;
  let state = initial;
  let seconds = 0;
  const events: ModelEvent[] = [];
  const refusals: { action: Action; reason: Reason }[] = [];
  const commit = (next: State, logged: ModelEvent[]) => {
    const before = state;
    state = next;
    events.push(...logged);
    const extra = options.after?.(before, next, logged) ?? [];
    events.push(...extra);
  };
  const run: GoldenRun<State, Action, Reason, Controls> = {
    get state() {
      return state;
    },
    get events() {
      return events;
    },
    get refusals() {
      return refusals;
    },
    get seconds() {
      return seconds;
    },
    act(a) {
      const r = model.apply(state, a);
      if (isRefused(r)) {
        refusals.push({ action: a, reason: r.refused });
        commit(state, r.events);
        return r.refused;
      }
      commit(r.state, r.events);
      return null;
    },
    must(a) {
      const reason = run.act(a);
      if (reason !== null) throw new Error(`Golden run: ${JSON.stringify(a)} was refused (${reason}) at ${seconds.toFixed(1)} s.`);
    },
    wait(limit, controls = {} as Controls, until) {
      const end = seconds + limit - 1e-9;
      while (seconds < end && !until?.(state)) {
        const r = model.tick(state, controls, dt);
        seconds += dt;
        if (r.state !== state || r.events.length) commit(r.state, r.events);
      }
    },
    adjust(f) {
      state = f(state);
    },
  };
  return run;
}
