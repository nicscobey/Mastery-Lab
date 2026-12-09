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
export type Target = "student" | "burette" | "flask" | "goggles" | "computer" | "indicator" | "stopcock" | "naoh" | "hcl";
/** On-screen controls the guide can draw attention to. */
export type Highlight = "view-overview" | "view-burette" | "view-flask" | "view-monitor" | "stopcock" | "swirl" | "new-trial";
/** "titrate": the close-up the bench eases to while the stopcock is open; "indicators": the dropper bottles, close up. */
export type View = "overview" | "burette" | "flask" | "monitor" | "titrate" | "indicators";

/** What the guide can see of the lab. */
export type LabSnapshot = {
  view: View;
  goggles: boolean;
  /** Indicator in the flask, if any. */
  indicator: IndicatorId | null;
  stopcockOpen: boolean;
  /** The burette has NaOH in it (it starts empty, for the student to fill). */
  buretteFilled: boolean;
  /** The flask holds its 25.00 mL of unknown HCl and stands under the burette (until then, a waste beaker does). */
  sampleIn: boolean;
  /** The student is swirling the flask (it's in their hand). */
  swirling: boolean;
  /** NaOH in the flask, mL (since the last fresh flask). */
  landedML: number;
  /** NaOH needed to reach equivalence for this unknown, mL (Salty knows it; the student doesn't). */
  equivalenceML: number;
  /** Burette reading now, mL (negative: the meniscus is above the 0.00 line, off the scale). */
  readingML: number;
  /** The burette has run dry (filled, but nothing left to run out). */
  buretteEmpty: boolean;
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
  /**
   * Passed over when reached, if true then (say, pipetting the sample when a
   * restarted trial already has a fresh one), so Salty never asks for
   * something already done.
   */
  skip?: (s: LabSnapshot) => boolean;
};

export type Interjection = {
  id: string;
  /** Fires when this becomes true (it was false on the previous snapshot). */
  when: (s: LabSnapshot, before: LabSnapshot) => boolean;
  /** Only during these steps (default: any). */
  during?: string[];
  /** Fire at most once per attempt (default true). */
  once?: boolean;
  /** Said at once, even mid-line (a mistake to stop right away, or a moment that won't wait). */
  urgent?: boolean;
  /**
   * Still worth saying (default: always). Checked until it's done: once
   * false, it's dropped, waiting or on screen, so Salty never gives advice
   * the moment has passed (say, "keep swirling" after the endpoint).
   */
  relevant?: (s: LabSnapshot) => boolean;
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

/** One point of a lab's briefing: plain text (for the start card and for Salty alike), staged for Salty. */
export type BriefingPoint = { text: string; mood?: Mood; gesture?: Gesture; at?: Target };

/**
 * What every lab explains before its procedure starts (a standard for all
 * labs, so a script can't leave it out): the goal, why it's worth doing, the
 * ideas needed to follow the procedure (each named, like "Endpoint"), and
 * the plan. Salty says it as the step `briefingStep` makes; the start card
 * shows it too, for free play.
 */
export type Briefing = {
  goal: BriefingPoint;
  why: BriefingPoint[];
  ideas: (BriefingPoint & { term: string })[];
  plan: BriefingPoint[];
};

export const BRIEFING_STEP = "briefing";

/** The briefing as a step of Salty's lines (no task: Next moves through it). */
export function briefingStep(b: Briefing): Step {
  const line = (p: BriefingPoint): Line => ({ text: p.text, mood: p.mood ?? "confident", gesture: p.gesture, at: p.at ?? "student" });
  return { id: BRIEFING_STEP, say: [b.goal, ...b.why, ...b.ideas, ...b.plan].map(line) };
}

export type Script = { briefing: Briefing; steps: Step[]; interjections: Interjection[] };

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
  if (script.steps[step].skip?.(s)) return enterStep(script, g, step + 1, s);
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

/** The interjection each scripted reaction line comes from (lines from outside the script have none). */
const sources = new WeakMap<Script, Map<Line, Interjection>>();
function sourceOf(script: Script, line: Line): Interjection | undefined {
  let map = sources.get(script);
  if (!map) {
    map = new Map();
    for (const i of script.interjections) for (const l of [i.say, ...(i.again ?? [])].flat()) map.set(l, i);
    sources.set(script, map);
  }
  return map.get(line);
}
const stillRelevant = (script: Script, line: Line, s: LabSnapshot) => sourceOf(script, line)?.relevant?.(s) ?? true;

/** Drops reactions the moment has passed, waiting or on screen. */
function dropStale(script: Script, g: GuideState, s: LabSnapshot): GuideState {
  const queue = g.queue.filter((l) => stillRelevant(script, l, s));
  const keep = !g.interjecting || stillRelevant(script, g.interjecting, s);
  if (queue.length === g.queue.length && keep) return g;
  return { ...g, queue, interjecting: keep ? g.interjecting : null };
}

/** The student pressed Next: finish the reaction being said, or move to the next line. */
export function advance(script: Script, g0: GuideState, s: LabSnapshot): GuideState {
  return withFix(script, nextLine(script, g0, s), s);
}

function nextLine(script: Script, g0: GuideState, s: LabSnapshot): GuideState {
  const g = dropStale(script, g0, s);
  if (g0.interjecting && !g.interjecting) return takeQueued(g);
  if (g.interjecting) return takeQueued({ ...g, interjecting: null }, waiting(g));
  if (g.fixing) return g;
  const step = script.steps[g.step];
  if (!step) return g;
  if (g.phase === "say") {
    if (g.line + 1 < step.say.length) return { ...g, line: g.line + 1 };
    // Reactions that came up while he was talking are said once he's waiting.
    return takeQueued(afterSay(script, g, s));
  }
  if (g.phase === "then") {
    if (g.line + 1 < (step.then?.length ?? 0)) return { ...g, line: g.line + 1 };
    return takeQueued(enterStep(script, g, g.step + 1, s));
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
  let next = dropStale(script, g, s);
  // Lines no longer worth saying: a mistake's warnings once it's put right
  // (or made again: the new warning replaces them, not repeated after it).
  const stale = new Set<Line>();
  const linesOf = (i: Interjection) => [i.say, ...(i.again ?? [])].flat();
  // A mistake put right: its warning goes, and the thanks come at once; then
  // the step's own task (and its highlight) is back.
  let urgent: Line[] = [];
  if (next.fixing && next.fixing.task.done(s)) {
    const id = next.fixing.id;
    script.interjections.filter((i) => i.id === id).forEach((i) => linesOf(i).forEach((l) => stale.add(l)));
    urgent = next.fixing.fixed;
    next = { ...next, fixing: null };
  }
  const stepId = script.steps[g.step]?.id;
  for (const i of script.interjections) {
    const times = next.fired.filter((id) => id === i.id).length;
    if ((i.once ?? true) && times) continue;
    if (i.during && (!stepId || !i.during.includes(stepId))) continue;
    if (i.when(s, before) && !i.when(before, before) && (i.relevant?.(s) ?? true)) {
      next = { ...next, fired: [...next.fired, i.id] };
      const lines = times && i.again?.length ? i.again[(times - 1) % i.again.length] : i.say;
      if (i.urgent) {
        // Its own earlier warnings, and those of the mistakes it covers.
        for (const j of script.interjections) {
          if (j === i || i.covers?.includes(j.id)) linesOf(j).forEach((l) => stale.add(l));
        }
        urgent = [...urgent, ...lines];
      } else next = { ...next, queue: [...next.queue, ...lines] };
      // An urgent mistake's fix starts now; a reminder's starts once he says it (withFix).
      const takeOver = !next.fixing || (i.covers?.includes(next.fixing.id) ?? false);
      if (i.urgent && i.fix && takeOver && !i.fix.done(s)) next = { ...next, fixing: { id: i.id, task: i.fix, fixed: i.fixed ?? [] } };
    }
  }
  if (stale.size) {
    next = { ...next, interjecting: next.interjecting && stale.has(next.interjecting) ? null : next.interjecting, queue: next.queue.filter((l) => !stale.has(l)) };
  }
  if (urgent.length) {
    // Said now: the line being said (a reaction) goes back in the queue, after these.
    const [first, ...rest] = urgent;
    const back = next.interjecting ? [next.interjecting] : [];
    next = { ...next, interjecting: first, queue: [...rest, ...back, ...next.queue] };
  }
  const task = next.fixing ? null : currentTask(script, next);
  if (task && task.done(s)) next = afterTask(script, next, s);
  // Done while he was still explaining it (the student went ahead): the rest
  // of the explanation is past its moment, so on to the step's closing lines.
  const step = script.steps[next.step];
  if (!next.fixing && next.phase === "say" && step?.task && step.task.done(s) && !step.task.done(before)) next = afterTask(script, next, s);
  // Other reactions only while waiting (no scripted line on screen).
  return withFix(script, takeQueued(next), s);
}

/**
 * A reminder that asks for something ("close the stopcock and add
 * phenolphthalein") makes that the student's task as he says it, so the
 * task box never shows a different task from what he just said; the step's
 * own task comes back once it's done.
 */
function withFix(script: Script, g: GuideState, s: LabSnapshot): GuideState {
  if (g.fixing || !g.interjecting) return g;
  const i = sourceOf(script, g.interjecting);
  if (!i?.fix || i.urgent || i.fix.done(s)) return g;
  return { ...g, fixing: { id: i.id, task: i.fix, fixed: i.fixed ?? [] } };
}

/**
 * Lines from outside the script: replies to something the student just
 * clicked (the wrong bottle, a step that isn't ready yet, a misread
 * reading). Said at once, even mid-line, since a reply that waits looks
 * like the click did nothing; the line it cut into comes back after. Any of
 * `supersedes` still being said or waiting is dropped first, so a reply to
 * the student's latest try replaces the reply to the one before rather
 * than queuing behind it. With no lines, just drops those.
 */
export function enqueue(g: GuideState, lines: Line[], supersedes: readonly Line[] = []): GuideState {
  const old = new Set(supersedes);
  const queue = g.queue.filter((l) => !old.has(l));
  const current = g.interjecting && !old.has(g.interjecting) ? g.interjecting : null;
  if (!lines.length) return takeQueued({ ...g, interjecting: current, queue });
  const [first, ...rest] = lines;
  // A reaction it cut into is said again after it.
  return { ...g, interjecting: first, queue: [...rest, ...(current ? [current] : []), ...queue] };
}

/**
 * A trial started over (New trial mid-trial): back to the step `stepId`
 * with the lab `s` as it is after the restart, `lines` said first. Whatever
 * Salty was saying or waiting to say, and any mistake being put right, goes:
 * the restart has put the bench right.
 */
export function restartAt(script: Script, g: GuideState, stepId: string, s: LabSnapshot, lines: Line[]): GuideState {
  const index = script.steps.findIndex((st) => st.id === stepId);
  if (index < 0) return g;
  const back = enterStep(script, { ...g, queue: [], interjecting: null, fixing: null }, index, s);
  return lines.length ? enqueue(back, lines) : back;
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
/** A fresh sample under the burette: acid in, nothing added yet. */
export const freshFlask = (s: LabSnapshot) => s.sampleIn && s.landedML === 0 && s.indicator === null;
export const fmt = (mL: number) => mL.toFixed(2);
