import type { IndicatorId } from "./indicators";
import type { TrialData } from "./attempt";

// The guide: Salty walks the student through the lab, one step at a time.
// A step has lines Salty says (the student moves on with Next), then usually
// a task: something to do in the lab, checked against a snapshot of the lab
// each time it changes. When the task is done, Salty says the step's closing
// lines and the next step begins. Interjections are short reactions to
// things the student does (an overshoot, a stopcock left open); they wait
// until Salty has finished his current line, so he never talks over himself.
//
// Everything here is plain data and pure functions; the script itself is in
// salty-script.ts.

export type Mood = "happy" | "confident" | "excited" | "focused" | "worried" | "thinking";
export type Gesture = "rest" | "wave" | "point" | "cheer" | "think" | "scratch" | "thumbs";
/** Things in the lab Salty can point or look at. */
export type Target = "student" | "burette" | "flask" | "goggles" | "computer" | "indicator" | "stopcock";
/** On-screen controls the guide can draw attention to. */
export type Highlight = "view-overview" | "view-burette" | "view-flask" | "view-monitor" | "stopcock" | "swirl" | "new-trial";
export type View = "overview" | "burette" | "flask" | "monitor";

/** What the guide can see of the lab. */
export type LabSnapshot = {
  view: View;
  goggles: boolean;
  /** Indicator in the flask, if any. */
  indicator: IndicatorId | null;
  stopcockOpen: boolean;
  /** NaOH in the flask, mL (since the last fresh flask). */
  landedML: number;
  /** NaOH needed to reach equivalence for this unknown, mL (Salty knows it; the student doesn't). */
  equivalenceML: number;
  /** Burette reading now, mL. */
  readingML: number;
  /** Rows of the results table (trial 1 = Rough, 2–4 = trials 1–3). */
  trials: TrialData[];
  /** Trials whose titre has been calculated. */
  calculated: number[];
};

export type Line = {
  text: string | ((s: LabSnapshot) => string);
  mood: Mood;
  gesture?: Gesture;
  /** Where Salty points or looks while saying it. */
  at?: Target;
};

export type Task = {
  /** Short instruction shown as the current task. */
  label: string | ((s: LabSnapshot) => string);
  done: (s: LabSnapshot) => boolean;
  highlight?: Highlight;
  at?: Target;
};

export type Step = {
  id: string;
  say: Line[];
  task?: Task;
  /** Said once the task is done. */
  then?: Line[];
};

export type Interjection = {
  id: string;
  /** Fires when this becomes true (it was false on the previous snapshot). */
  when: (s: LabSnapshot, before: LabSnapshot) => boolean;
  /** Only during these steps (default: any). */
  during?: string[];
  /** Fire at most once per attempt (default true). */
  once?: boolean;
  say: Line[];
};

export type Script = { steps: Step[]; interjections: Interjection[] };

export type GuideState = {
  step: number;
  /** "say": the step's opening lines; "task": waiting for the task; "then": closing lines; "end": finished. */
  phase: "say" | "task" | "then" | "end";
  line: number;
  /** Reactions waiting to be said, and the one being said (if any). */
  queue: Line[];
  interjecting: Line | null;
  fired: string[];
};

export function startGuide(): GuideState {
  return { step: 0, phase: "say", line: 0, queue: [], interjecting: null, fired: [] };
}

/** The line Salty is saying now (null while he waits for a task, or at the end). */
export function currentLine(script: Script, g: GuideState): Line | null {
  if (g.interjecting) return g.interjecting;
  const step = script.steps[g.step];
  if (!step) return null;
  if (g.phase === "say") return step.say[g.line] ?? null;
  if (g.phase === "then") return step.then?.[g.line] ?? null;
  return null;
}

/** The task the student is working on, if any. */
export function currentTask(script: Script, g: GuideState): Task | null {
  const step = script.steps[g.step];
  return step && g.phase === "task" ? (step.task ?? null) : null;
}

export const resolve = <T>(v: T | ((s: LabSnapshot) => T), s: LabSnapshot): T =>
  typeof v === "function" ? (v as (s: LabSnapshot) => T)(s) : v;

/** Moves to the start of a step, skipping straight to its task if it has no opening lines. */
function enterStep(script: Script, g: GuideState, step: number, s: LabSnapshot): GuideState {
  if (step >= script.steps.length) return { ...g, step, phase: "end", line: 0 };
  const next: GuideState = { ...g, step, phase: "say", line: 0 };
  return script.steps[step].say.length ? next : afterSay(script, next, s);
}

/** After the opening lines: wait for the task, or (no task, or already done) finish the step. */
function afterSay(script: Script, g: GuideState, s: LabSnapshot): GuideState {
  const step = script.steps[g.step];
  if (step.task && !step.task.done(s)) return { ...g, phase: "task", line: 0 };
  return afterTask(script, g, s);
}

function afterTask(script: Script, g: GuideState, s: LabSnapshot): GuideState {
  const step = script.steps[g.step];
  if (step.then?.length) return { ...g, phase: "then", line: 0 };
  return enterStep(script, g, g.step + 1, s);
}

/** The student pressed Next: finish the reaction being said, or move to the next line. */
export function advance(script: Script, g: GuideState, s: LabSnapshot): GuideState {
  if (g.interjecting) return takeQueued({ ...g, interjecting: null });
  const step = script.steps[g.step];
  if (!step) return g;
  if (g.phase === "say") {
    if (g.line + 1 < step.say.length) return { ...g, line: g.line + 1 };
    return afterSay(script, g, s);
  }
  if (g.phase === "then") {
    if (g.line + 1 < (step.then?.length ?? 0)) return { ...g, line: g.line + 1 };
    return enterStep(script, g, g.step + 1, s);
  }
  return g;
}

/** Starts the next queued reaction, but only when Salty isn't mid-line. */
function takeQueued(g: GuideState): GuideState {
  if (g.interjecting || !g.queue.length) return g;
  const [first, ...rest] = g.queue;
  return { ...g, interjecting: first, queue: rest };
}

/**
 * The lab changed: complete the task if it's done now, and queue any
 * reactions. Reactions are said when Salty is between lines (waiting for a
 * task, or at the end), so the scripted explanation is never cut off.
 */
export function observe(script: Script, g: GuideState, s: LabSnapshot, before: LabSnapshot): GuideState {
  let next = g;
  const stepId = script.steps[g.step]?.id;
  for (const i of script.interjections) {
    if ((i.once ?? true) && next.fired.includes(i.id)) continue;
    if (i.during && (!stepId || !i.during.includes(stepId))) continue;
    if (i.when(s, before) && !i.when(before, before)) {
      next = { ...next, queue: [...next.queue, ...i.say], fired: [...next.fired, i.id] };
    }
  }
  const task = currentTask(script, next);
  if (task && task.done(s)) next = afterTask(script, next, s);
  // Only interject while waiting (no scripted line on screen).
  if (next.phase === "task" || next.phase === "end") next = takeQueued(next);
  return next;
}

/**
 * Lines from outside the script (say, a reaction to clicking the wrong
 * bottle): said as soon as Salty isn't mid-line, like any reaction.
 */
export function enqueue(g: GuideState, lines: Line[]): GuideState {
  const next = { ...g, queue: [...g.queue, ...lines] };
  return next.phase === "task" || next.phase === "end" ? takeQueued(next) : next;
}

// ---------------------------------------------------------------- helpers for the script

export const trialRow = (s: LabSnapshot, trial: number) => s.trials.find((t) => t.trial === trial);
export const titreOf = (s: LabSnapshot, trial: number) => {
  const t = trialRow(s, trial);
  return t && t.initialReadingML !== null && t.finalReadingML !== null ? t.finalReadingML - t.initialReadingML : null;
};
/** How far past equivalence the flask is, mL (negative: not there yet). */
export const pastEquivalence = (s: LabSnapshot) => s.landedML - s.equivalenceML;
/** The indicator has changed color for good: at or past equivalence, with phenolphthalein in. */
export const atEndpoint = (s: LabSnapshot) => s.indicator !== null && pastEquivalence(s) >= -1e-9;
export const freshFlask = (s: LabSnapshot) => s.landedML === 0 && s.indicator === null;
export const fmt = (mL: number) => mL.toFixed(2);
