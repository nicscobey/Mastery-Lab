// The guide engine every lab shares: Salty walks the student through the
// lab, one step at a time. A step has lines Salty says (the student moves on
// with Next), then usually a task: something to do in the lab, checked
// against a snapshot of the lab each time it changes. When the task is done,
// Salty says the step's closing lines and the next step begins.
// Interjections are short reactions to things the student does; they wait
// until Salty has finished his current line, so he never talks over himself.
// A mistake that matters is urgent: Salty stops mid-line to call it out, and
// the student has to put it right (a "fix") before he carries on.
//
// Each lab brings its own snapshot S (what the guide can see of the lab),
// targets T (things Salty can point or look at; "student" is the camera) and
// highlights H (controls the guide can draw attention to). Everything here
// is plain data and pure functions.

/** Salty's face. */
export type Mood = "happy" | "confident" | "excited" | "focused" | "worried" | "thinking";
/** What Salty does with his arms. */
export type Gesture = "rest" | "wave" | "point" | "cheer" | "think" | "scratch" | "thumbs";

export type Line<S, T extends string = string> = {
  text: string | ((s: S) => string);
  mood: Mood;
  gesture?: Gesture;
  /** Where Salty points or looks while saying it. */
  at?: T;
};

export type Task<S, T extends string = string, H extends string = string> = {
  /** Short instruction shown as the current task. */
  label: string | ((s: S) => string);
  done: (s: S) => boolean;
  highlight?: H;
  at?: T;
  /** Salty's line for the task: it stays in his bubble until the task is done. */
  line?: Line<S, T>;
};

export type Step<S, T extends string = string, H extends string = string> = {
  id: string;
  say: Line<S, T>[];
  task?: Task<S, T, H>;
  /** Said once the task is done. */
  then?: Line<S, T>[];
  /**
   * Passed over when reached, if true then (say, pipetting the sample when a
   * restarted trial already has a fresh one), so Salty never asks for
   * something already done.
   */
  skip?: (s: S) => boolean;
  /**
   * Only when the script follows the bench: a reply on screen stays when the
   * guide moves between steps of the same part (say, the notebook's).
   */
  part?: string;
};

export type Interjection<S, T extends string = string, H extends string = string> = {
  id: string;
  /** Fires when this becomes true (it was false on the previous snapshot). */
  when: (s: S, before: S) => boolean;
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
  relevant?: (s: S) => boolean;
  say: Line<S, T>[];
  /**
   * Said instead of `say` when it fires again (needs `once: false`), in turn,
   * so a repeated mistake gets a fresh warning rather than the same words.
   */
  again?: Line<S, T>[][];
  /** What the student must do to put it right before the guide goes on. */
  fix?: Task<S, T, H>;
  /** Said once it's put right. */
  fixed?: Line<S, T>[];
  /**
   * Mistakes whose fix this one's fix includes: if one of them is being put
   * right when this fires, this fix takes over (so both get done).
   */
  covers?: string[];
};

/** One point of a lab's briefing: plain text (for the start card and for Salty alike), staged for Salty. */
export type BriefingPoint<T extends string = string> = { text: string; mood?: Mood; gesture?: Gesture; at?: T };

/**
 * What every lab explains before its procedure starts (a standard for all
 * labs, so a script can't leave it out): the goal, why it's worth doing, the
 * ideas needed to follow the procedure (each named, like "Endpoint"), and
 * the plan. Salty says it as the step `briefingStep` makes; the start card
 * shows it too, for free play.
 */
export type Briefing<T extends string = string> = {
  goal: BriefingPoint<T>;
  why: BriefingPoint<T>[];
  ideas: (BriefingPoint<T> & { term: string })[];
  plan: BriefingPoint<T>[];
};

export const BRIEFING_STEP = "briefing";

/** The briefing as a step of Salty's lines (no task: Next moves through it). */
export function briefingStep<S, T extends string, H extends string = string>(b: Briefing<T>): Step<S, T, H> {
  const line = (p: BriefingPoint<T>): Line<S, T> => ({ text: p.text, mood: p.mood ?? "confident", gesture: p.gesture, at: p.at ?? ("student" as T) });
  return { id: BRIEFING_STEP, say: [b.goal, ...b.why, ...b.ideas, ...b.plan].map(line) };
}

export type Script<S, T extends string = string, H extends string = string> = {
  briefing: Briefing<T>;
  steps: Step<S, T, H>[];
  interjections: Interjection<S, T, H>[];
  /**
   * The step comes from the bench: always the first one whose task isn't
   * done, so undoing something goes back a step and doing things early goes
   * on. Only the opening step (the briefing) has lines to click through;
   * every other step has a task with its `line`.
   */
  followsBench?: boolean;
};

export type GuideState<S, T extends string = string, H extends string = string> = {
  step: number;
  /** "say": the step's opening lines; "task": waiting for the task; "then": closing lines; "end": finished. */
  phase: "say" | "task" | "then" | "end";
  line: number;
  /** Reactions waiting to be said, and the one being said (if any). */
  queue: Line<S, T>[];
  interjecting: Line<S, T> | null;
  fired: string[];
  /** A mistake being put right: its fix is the student's task until it's done (then `fixed` is said). */
  fixing: { id: string; task: Task<S, T, H>; fixed: Line<S, T>[] } | null;
};

export function startGuide<S, T extends string = string, H extends string = string>(): GuideState<S, T, H> {
  return { step: 0, phase: "say", line: 0, queue: [], interjecting: null, fired: [], fixing: null };
}

/** The line Salty is saying now (null while he waits for a task or a fix, or at the end). */
export function currentLine<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>): Line<S, T> | null {
  if (g.interjecting) return g.interjecting;
  if (g.fixing) return null;
  const step = script.steps[g.step];
  if (!step) return null;
  if (g.phase === "say") return step.say[g.line] ?? null;
  if (g.phase === "then") return step.then?.[g.line] ?? null;
  return (g.phase === "task" && step.task?.line) || null;
}

/** The task the student is working on, if any (putting a mistake right comes first). */
export function currentTask<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>): Task<S, T, H> | null {
  if (g.fixing) return g.interjecting ? null : g.fixing.task;
  const step = script.steps[g.step];
  return step && g.phase === "task" ? (step.task ?? null) : null;
}

export const resolve = <V, S>(v: V | ((s: S) => V), s: S): V =>
  typeof v === "function" ? (v as (s: S) => V)(s) : v;

/** The first step whose task isn't done (steps.length when all are). */
export function firstNotDone<S, T extends string, H extends string>(steps: readonly Step<S, T, H>[], s: NoInfer<S>): number {
  const i = steps.findIndex((step) => step.task && !step.task.done(s));
  return i < 0 ? steps.length : i;
}

/** A script that follows the bench: on to (or back to) the first step not done, with replies to the last step dropped. */
function follow<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>, before: NoInfer<S>): GuideState<S, T, H> {
  const was = firstNotDone(script.steps, before);
  const now = firstNotDone(script.steps, s);
  if (was === now) return g;
  const part = script.steps[was]?.part;
  const next = part !== undefined && part === script.steps[now]?.part ? g : { ...g, queue: [], interjecting: null, fixing: null };
  // Still being briefed: the first task waits until he's finished.
  const here = script.steps[g.step];
  return here && !here.task ? next : enterStep(script, next, now, s);
}

/**
 * Where a saved run carries on: the opening step with `said` of its lines
 * heard, or, once they all were, the step after it.
 */
export function resumeGuide<S, T extends string, H extends string>(script: Script<S, T, H>, s: NoInfer<S>, said: number): GuideState<S, T, H> {
  const g = startGuide<S, T, H>();
  return said < script.steps[0].say.length ? { ...g, line: Math.max(0, said) } : enterStep(script, g, 1, s);
}

/** How many of the opening step's lines the student has moved past (what `resumeGuide` takes). */
export function openingSaid<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>): number {
  return g.step === 0 ? g.line : script.steps[0].say.length;
}

/** Moves to the start of a step, skipping straight to its task if it has no opening lines. */
function enterStep<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, to: number, s: NoInfer<S>): GuideState<S, T, H> {
  const step = script.followsBench ? firstNotDone(script.steps, s) : to;
  if (step >= script.steps.length) return { ...g, step, phase: "end", line: 0 };
  if (script.steps[step].skip?.(s)) return enterStep(script, g, step + 1, s);
  const next: GuideState<S, T, H> = { ...g, step, phase: "say", line: 0 };
  return script.steps[step].say.length ? next : afterSay(script, next, s);
}

/** After the opening lines: wait for the task, or (no task, or already done) finish the step. */
function afterSay<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
  const step = script.steps[g.step];
  if (step.task && !step.task.done(s)) return { ...g, phase: "task", line: 0 };
  return afterTask(script, g, s);
}

function afterTask<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
  const step = script.steps[g.step];
  if (step.then?.length) return { ...g, phase: "then", line: 0 };
  return enterStep(script, g, g.step + 1, s);
}

/**
 * A saved run opened at step `index`, with the bench `s` as it was left: from
 * the step's first line, or, if its task was already done, from what comes
 * after it (never asking for it again).
 */
export function openAt<S, T extends string, H extends string>(script: Script<S, T, H>, index: number, fired: string[], s: NoInfer<S>): GuideState<S, T, H> {
  const g = { ...startGuide<S, T, H>(), step: index, fired };
  return script.steps[index]?.task?.done(s) ? afterTask(script, g, s) : g;
}

/** The interjection each scripted reaction line comes from (lines from outside the script have none). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sources = new WeakMap<object, Map<object, any>>();
function sourceOf<S, T extends string, H extends string>(script: Script<S, T, H>, line: Line<S, T>): Interjection<S, T, H> | undefined {
  let map = sources.get(script) as Map<Line<S, T>, Interjection<S, T, H>> | undefined;
  if (!map) {
    map = new Map();
    for (const i of script.interjections) for (const l of [i.say, ...(i.again ?? [])].flat()) map.set(l, i);
    sources.set(script, map);
  }
  return map.get(line);
}
const stillRelevant = <S, T extends string, H extends string>(script: Script<S, T, H>, line: Line<S, T>, s: NoInfer<S>) => sourceOf(script, line)?.relevant?.(s) ?? true;

/** Drops reactions the moment has passed, waiting or on screen. */
function dropStale<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
  const queue = g.queue.filter((l) => stillRelevant(script, l, s));
  const keep = !g.interjecting || stillRelevant(script, g.interjecting, s);
  if (queue.length === g.queue.length && keep) return g;
  return { ...g, queue, interjecting: keep ? g.interjecting : null };
}

/** The student pressed Next: finish the reaction being said, or move to the next line. */
export function advance<S, T extends string, H extends string>(script: Script<S, T, H>, g0: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
  return withFix(script, nextLine(script, g0, s), s);
}

function nextLine<S, T extends string, H extends string>(script: Script<S, T, H>, g0: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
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
const waiting = <S, T extends string, H extends string>(g: GuideState<S, T, H>) => g.phase === "task" || g.phase === "end" || g.fixing !== null;

/** Starts the next queued reaction, if Salty is free to say it (`now`). */
function takeQueued<S, T extends string, H extends string>(g: GuideState<S, T, H>, now = waiting(g)): GuideState<S, T, H> {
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
export function observe<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>, before: NoInfer<S>): GuideState<S, T, H> {
  let next = dropStale(script, script.followsBench ? follow(script, g, s, before) : g, s);
  // Lines no longer worth saying: a mistake's warnings once it's put right
  // (or made again: the new warning replaces them, not repeated after it).
  const stale = new Set<Line<S, T>>();
  const linesOf = (i: Interjection<S, T, H>) => [i.say, ...(i.again ?? [])].flat();
  // A mistake put right: its warning goes, and the thanks come at once; then
  // the step's own task (and its highlight) is back.
  let urgent: Line<S, T>[] = [];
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
function withFix<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, s: NoInfer<S>): GuideState<S, T, H> {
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
export function enqueue<S, T extends string, H extends string>(g: GuideState<S, T, H>, lines: Line<S, T>[], supersedes: readonly Line<S, T>[] = []): GuideState<S, T, H> {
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
export function restartAt<S, T extends string, H extends string>(script: Script<S, T, H>, g: GuideState<S, T, H>, stepId: string, s: NoInfer<S>, lines: Line<S, T>[]): GuideState<S, T, H> {
  const index = script.steps.findIndex((st) => st.id === stepId);
  if (index < 0) return g;
  const back = enterStep(script, { ...g, queue: [], interjecting: null, fixing: null }, index, s);
  return lines.length ? enqueue(back, lines) : back;
}
