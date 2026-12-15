// Guided steps as data (docs/labs/lab-framework.md §7, `steps`): each has the
// task the tracker shows and a done-check on the lab's state. The step the
// student is on is the first one not done; every step before it is done.

export type GuidedStep<State> = {
  id: string;
  /** What the tracker shows: "Tare the balance with the weigh boat". */
  task: string;
  /** Salty's first line for the step. */
  line: string;
  done: (s: State) => boolean;
};

/** The index of the first step not done (steps.length when all are). */
export function currentStep<State>(steps: readonly GuidedStep<State>[], s: State): number {
  const i = steps.findIndex((step) => !step.done(s));
  return i < 0 ? steps.length : i;
}
