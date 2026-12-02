import type { IndicatorId } from "./indicators";
import type { TrialData } from "./attempt";

// The guide: Salty walks the student through the lab, one step at a time.
// A step has lines Salty says (the student moves on with Next), then usually
// a task: something to do in the lab, checked against a snapshot of the lab
// each time it changes. When the task is done, Salty says the step's closing
// lines and the next step begins. Interjections are short reactions to
// things the student does (an overshoot, a stopcock left open); they wait
// until Salty has finished his current line, so he never talks over himself.
// A mistake that matters (handling chemicals without goggles, running NaOH
// in before the trial is set up) is urgent: Salty stops mid-line to call it
// out, and the student has to put it right (a "fix") before he carries on
// from where he left off.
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
  /** The student is swirling the flask (it's in their hand). */
  swirling: boolean;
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
  /** Said at once, even mid-line (a mistake to stop right away). */
  urgent?: boolean;
  say: Line[];
  /**
   * Said instead of `say` when it fires again (needs `once: false`), in turn,
   * so a repeated mistake gets a fresh warning rather than the same words.
   */
  again?: Line[][];
  /** What the student must do to put it right before the guide goes on. */
  fix?: Task;
  /** Said once it's put right. */
  fixed?: Line[];
  /**
   * Mistakes whose fix this one's fix includes: if one of them is being put
   * right when this fires, this fix takes over (so both get done).
   */
  covers?: string[];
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
  /** A mistake being put right: its fix is the student's task until it's done (then `fixed` is said). */
  fixing: { id: string; task: Task; fixed: Line[] } | null;
};

export function startGuide(): GuideState {
  return { step: 0, phase: "say", line: 0, queue: [], interjecting: null, fired: [], fixing: null };
}

/** The line Salty is saying now (null while he waits for a task or a fix, or at the end). */
export function currentLine(script: Script, g: GuideState): Line | null {
  if (g.interjecting) return g.interjecting;
  if (g.fixing) return null;
  const step = script.steps[g.step];
  if (!step) return null;
  if (g.phase === "say") return step.say[g.line] ?? null;
  if (g.phase === "then") return step.then?.[g.line] ?? null;
  return null;
}

/** The task the student is working on, if any (putting a mistake right comes first). */
export function currentTask(script: Script, g: GuideState): Task | null {
  if (g.fixing) return g.interjecting ? null : g.fixing.task;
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
  if (g.interjecting) return takeQueued({ ...g, interjecting: null }, waiting(g));
  if (g.fixing) return g;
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

/** Salty is between lines: waiting for a task or a fix, or finished. */
const waiting = (g: GuideState) => g.phase === "task" || g.phase === "end" || g.fixing !== null;

/** Starts the next queued reaction, if Salty is free to say it (`now`). */
function takeQueued(g: GuideState, now = waiting(g)): GuideState {
  if (g.interjecting || !g.queue.length || !now) return g;
  const [first, ...rest] = g.queue;
  return { ...g, interjecting: first, queue: rest };
}

/**
 * The lab changed: complete the task if it's done now, and queue any
 * reactions. Reactions are said when Salty is between lines (waiting for a
 * task, or at the end), so the scripted explanation is never cut off, except
 * urgent ones (mistakes), which he says at once; their fix then becomes the
 * student's task until it's done.
 */
export function observe(script: Script, g: GuideState, s: LabSnapshot, before: LabSnapshot): GuideState {
  let next = g;
  // A mistake put right: thanks, then on with the lesson.
  let urgent: Line[] = [];
  if (next.fixing && next.fixing.task.done(s)) {
    urgent = next.fixing.fixed;
    next = { ...next, fixing: null };
  }
  // Earlier warnings for a mistake made again: replaced by the new one, not repeated after it.
  const stale = new Set<Line>();
  const stepId = script.steps[g.step]?.id;
  for (const i of script.interjections) {
    const times = next.fired.filter((id) => id === i.id).length;
    if ((i.once ?? true) && times) continue;
    if (i.during && (!stepId || !i.during.includes(stepId))) continue;
    if (i.when(s, before) && !i.when(before, before)) {
      next = { ...next, fired: [...next.fired, i.id] };
      const lines = times && i.again?.length ? i.again[(times - 1) % i.again.length] : i.say;
      if (i.urgent) {
        // Its own earlier warnings, and those of the mistakes it covers.
        for (const j of script.interjections) {
          if (j === i || i.covers?.includes(j.id)) [j.say, ...(j.again ?? [])].flat().forEach((l) => stale.add(l));
        }
        urgent = [...urgent, ...lines];
      } else next = { ...next, queue: [...next.queue, ...lines] };
      const takeOver = !next.fixing || (i.covers?.includes(next.fixing.id) ?? false);
      if (i.fix && takeOver && !i.fix.done(s)) next = { ...next, fixing: { id: i.id, task: i.fix, fixed: i.fixed ?? [] } };
    }
  }
  if (urgent.length) {
    // Said now: the line being said (a reaction) goes back in the queue, after these.
    const [first, ...rest] = urgent;
    const back = next.interjecting && !stale.has(next.interjecting) ? [next.interjecting] : [];
    next = { ...next, interjecting: first, queue: [...rest, ...back, ...next.queue.filter((l) => !stale.has(l))] };
  }
  const task = next.fixing ? null : currentTask(script, next);
  if (task && task.done(s)) next = afterTask(script, next, s);
  // Other reactions only while waiting (no scripted line on screen).
  return takeQueued(next);
}

/**
 * Lines from outside the script (say, a reaction to clicking the wrong
 * bottle): said as soon as Salty isn't mid-line, like any reaction.
 */
export function enqueue(g: GuideState, lines: Line[]): GuideState {
  return takeQueued({ ...g, queue: [...g.queue, ...lines] });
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
