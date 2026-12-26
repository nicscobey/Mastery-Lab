import type { Applied, ModelEvent, Refused } from "../core/model";
import type { Briefing, Line, Script } from "../core/guide";

// A guided lab as data: steps that show, then ask, on a bench that is a pure
// model. The labs on ionic equations and the activity series both run on
// this; each brings its own stage (what's on the bench), its own actions and
// its own steps. Steps are done for good, in order.

export type Say = Omit<Line<unknown>, "text"> & { text: string };

/** Something to fill in on the card. */
export type Field = {
  id: string;
  label: string;
  /** What's right, as written on the card. For "many": every right choice, in the card's order, joined with "|". */
  right: string;
  /** Why `given` is wrong, and how to get it right. */
  help: (given: string) => string;
  /** How to work it out, for "Show me how" (left out: `help` says it whatever was given). */
  how?: string;
} & ({ kind: "choice"; choices: readonly string[] } | { kind: "many"; choices: readonly string[] } | { kind: "number"; /** A measured number: decimals can be typed, and this share either way is right (0.02 is 2%). */ near?: number } | EquationKind);
/** Coefficients to fill in, kept as "2,1,2". A box left empty is a 1. `parts`: the formulas, `arrow`: how many are before the arrow. */
type EquationKind = { kind: "equation"; parts: readonly string[]; arrow: number };

/** `S` what's on the bench, `N` what a step can wait for, `C` the card's picture, `P` the parts' names. */
export type Step<S, N, C, P extends string = string> = {
  id: string;
  part: P;
  say: Say[];
  /** The tracker's task. */
  task: string;
  /** Salty's line while it's the task. */
  line: Say;
  then?: Say[];
  /** What's on the bench as the step begins. */
  load?: S;
  /** Done as soon as it's so. */
  need?: N;
  /** Done when these are answered. */
  fields?: Field[];
  /** Over the answer card. */
  ask?: string;
  card?: C;
  /** Displays switched off, because what they'd show is the question. */
  off?: readonly string[];
  /** Counts toward the score: one try, then the answer is explained. */
  final?: boolean;
  /** One more of the same kind, only for a student who missed any of these steps (or asked how). */
  again?: readonly string[];
  /** A mystery's own part, to practice again. */
  tests?: P;
  /** Once answered, the bench shows it. */
  prove?: S;
};

export type Answer = {
  given: string;
  right: boolean;
  /** Wrong tries before this. */
  misses: number;
  /** Asked "Show me how": `help` says how, not what went wrong. */
  shown?: boolean;
  /** What the mistake was (null once it's right). */
  help: string | null;
};
export type Bench<S> = {
  stage: S;
  /** Steps finished, in order. */
  done: string[];
  /** Steps whose own stage has been set. */
  loaded: string[];
  /** By step, then field. */
  answers: Record<string, Record<string, Answer>>;
  /** What's been tried on the bench, each once, in order. */
  tried: string[];
};

export type CardAction = { type: "load" } | { type: "answer"; given: Record<string, string> } | { type: "how" };
export type CardRefusal = "card_first" | "not_yet" | "not_here" | "blank" | "not_a_number";

/** A lab's own bench: what each action does, and when a step's need is met. */
export type Rules<S, A extends { type: string }, R extends string, N> = {
  start: S;
  /** `need`: what the step is waiting for (null in free play). */
  act: (stage: S, action: A, need: N | null, tried: readonly string[]) => { stage: S; tried?: string } | { refused: R };
  reached: (need: N, stage: S, tried: readonly string[]) => boolean;
  refusalText: (no: R, a: A) => string;
};

export const initialBench = <S>(stage: S): Bench<S> => ({ stage, done: [], loaded: [], answers: {}, tried: [] });
type AnyStep<S, N> = Step<S, N, unknown>;

/** A kept run, picked up after the lab gained steps: any new one before the last step finished counts as done. */
export function caughtUp<S, N>(steps: readonly AnyStep<S, N>[], b: Bench<S>): Bench<S> {
  const last = steps.findLastIndex((s) => b.done.includes(s.id));
  return { ...b, done: steps.slice(0, last + 1).map((s) => s.id) };
}
/** The step the bench is on (undefined: all done, or free play with no steps). */
export const stepOf = <T extends { id: string }>(steps: readonly T[], b: Bench<unknown>): T | undefined => steps.find((s) => !b.done.includes(s.id));

const missed = (b: Bench<unknown>, id: string) => Object.values(b.answers[id] ?? {}).some((a) => a.misses > 0);
/** Done, and past any "one more like it" that this student doesn't need. */
function finish<S, N>(steps: readonly AnyStep<S, N>[], b: Bench<S>, step: AnyStep<S, N>): Bench<S> {
  const done = [...b.done, step.id];
  for (const next of steps.slice(steps.indexOf(step) + 1)) {
    if (!next.again || next.again.some((id) => missed(b, id))) break;
    done.push(next.id);
  }
  return { ...b, done };
}

/** What was typed, as the card writes it. Null: it can't be read. */
export function tidy(field: Field, typed: string): string | null {
  const text = typed.trim();
  // Whatever a calculator shows, even a wrong answer that's far too big.
  if (field.kind === "number" && field.near) return /^-?(\d+(\.\d*)?|\.\d+)$/.test(text.replaceAll(",", "")) ? String(Number(text.replaceAll(",", ""))) : null;
  if (field.kind === "number") return /^\d{1,2}$/.test(text) ? String(Number(text)) : null;
  if (field.kind === "equation") {
    const boxes = text.split(",").map((t) => t.trim() || "1");
    return text.replace(/[,\s]/g, "") !== "" && boxes.length === field.parts.length && boxes.every((t) => /^\d{1,2}$/.test(t) && Number(t) > 0) ? boxes.map(Number).join(",") : null;
  }
  return text === "" ? null : typed;
}
const isRight = (f: Field, given: string) => (f.kind === "number" && f.near ? Math.abs(Number(given) - Number(f.right)) <= f.near * Number(f.right) + 1e-9 : given === f.right);
/** One choice of a "many" box, put in or taken out, in the card's order. */
export function toggled(choices: readonly string[], given: string, choice: string): string {
  const on = new Set(given ? given.split("|") : []);
  if (!on.delete(choice)) on.add(choice);
  return choices.filter((c) => on.has(c)).join("|");
}
export function written(field: Field, given: string): string {
  if (field.kind === "many") return given.split("|").join(", ");
  if (field.kind !== "equation" || !given) return given;
  const n = given.split(",");
  const side = (from: number, to?: number) => field.parts.slice(from, to).map((p, i) => (n[from + i] === "1" ? p : `${n[from + i]} ${p}`)).join(" + ");
  return `${side(0, field.arrow)} → ${side(field.arrow)}`;
}

export function apply<S, A extends { type: string }, R extends string, N>(rules: Rules<S, A, R, N>, steps: readonly AnyStep<S, N>[], b: Bench<S>, a: A | CardAction): Applied<Bench<S>> | Refused<R | CardRefusal> {
  const step = stepOf(steps, b);
  const guided = steps.length > 0;
  const events: ModelEvent[] = [];
  const refuse = (refused: R | CardRefusal): Refused<R | CardRefusal> => ({ refused, events: [] });
  if (a.type === "load") {
    if (!step?.load || b.loaded.includes(step.id)) return { state: b, events };
    return { state: { ...b, stage: step.load, loaded: [...b.loaded, step.id] }, events };
  }
  if (a.type === "answer") {
    if (!step?.fields) return refuse("not_here");
    const typed = (a as Extract<CardAction, { type: "answer" }>).given;
    const was = b.answers[step.id] ?? {};
    const next: Record<string, Answer> = { ...was };
    for (const f of step.fields) {
      if (was[f.id]?.right) continue;
      const given = tidy(f, typed[f.id] ?? "");
      if (given === null) return refuse((typed[f.id] ?? "").replace(/[,\s]/g, "") === "" ? "blank" : "not_a_number");
      const right = isRight(f, given);
      next[f.id] = { given, right, misses: (was[f.id]?.misses ?? 0) + (right ? 0 : 1), help: right ? null : f.help(given) };
      events.push({ type: "answer_checked", detail: { id: `${step.id}.${f.id}`, given, right } });
    }
    const over = step.final || step.fields.every((f) => next[f.id].right);
    let state: Bench<S> = { ...b, answers: { ...b.answers, [step.id]: next } };
    if (over) state = { ...finish(steps, state, step), stage: step.prove ?? b.stage };
    return { state, events };
  }
  if (a.type === "how") {
    if (!step?.fields || step.final) return refuse("not_here");
    const next: Record<string, Answer> = { ...b.answers[step.id] };
    for (const f of step.fields) {
      const was = next[f.id];
      // Looking counts as one miss, however often it's looked at.
      if (!was?.right) next[f.id] = { given: "", right: false, misses: Math.max(1, was?.misses ?? 0), help: f.how ?? f.help(""), shown: true };
    }
    return { state: { ...b, answers: { ...b.answers, [step.id]: next } }, events };
  }
  if (step?.fields) return refuse("card_first");
  if (guided && !step?.need) return refuse("not_yet");
  const res = rules.act(b.stage, a as A, step?.need ?? null, b.tried);
  if ("refused" in res) return refuse(res.refused);
  events.push({ type: "stage_changed", detail: { by: a.type } });
  let state: Bench<S> = { ...b, stage: res.stage, tried: res.tried && !b.tried.includes(res.tried) ? [...b.tried, res.tried] : b.tried };
  if (step?.need && rules.reached(step.need, state.stage, state.tried)) {
    state = finish(steps, state, step);
    events.push({ type: "step_done", detail: { step: step.id } });
  }
  return { state, events };
}

/** Why the card or the bench won't, in words. */
export function cardRefusalText(no: CardRefusal): string {
  switch (no) {
    case "card_first":
      return "Finish the card first. It's asking about what's on the bench now.";
    case "not_yet":
      return "Not just yet. Do the task at the top left first.";
    case "not_here":
      return "There's nothing to use that on just now.";
    case "blank":
      return "Fill in every part of the card first, then check it.";
    case "not_a_number":
      return "I can't read one of those. Type only the number, like 2.";
  }
}
const CARD_REFUSALS: readonly string[] = ["card_first", "not_yet", "not_here", "blank", "not_a_number"] satisfies CardRefusal[];
export const isCardRefusal = (no: string): no is CardRefusal => CARD_REFUSALS.includes(no);

// ---------------------------------------------------------------- the results

export type Result = { step: string; label: string; given: string; right: boolean; correct: string; help: string | null };

/** The mystery questions: every box, right or not. */
export function results<S, N>(steps: readonly AnyStep<S, N>[], b: Bench<S>): Result[] {
  return steps
    .filter((s) => s.final)
    .flatMap((s) =>
      (s.fields ?? []).map((f) => {
        const a = b.answers[s.id]?.[f.id];
        return { step: s.id, label: f.label, given: written(f, a?.given ?? ""), right: a?.right ?? false, correct: written(f, f.right), help: a?.help ?? null };
      }),
    );
}
/** Practice steps that took more than one try. */
export const stumbles = <S, N, T extends AnyStep<S, N>>(steps: readonly T[], b: Bench<S>): T[] => steps.filter((s) => !s.final && missed(b, s.id));
/** The parts worth practicing again: one that took more than one try, or that a missed mystery question is about. */
export function partsToRepeat<S, N>(steps: readonly AnyStep<S, N>[], b: Bench<S>): string[] {
  const parts = new Set([...stumbles(steps, b).map((s) => s.part), ...steps.filter((s) => s.final && results([s], b).some((r) => !r.right)).map((s) => s.tests)]);
  return [...new Set(steps.map((s) => s.part))].filter((id) => parts.has(id));
}

// ---------------------------------------------------------------- Salty

export const ALL_DONE: Say = { text: "That's everything! Hand in when you're ready, and you'll see how the mystery questions went.", mood: "excited", gesture: "cheer" };
export const PART_DONE: Say = { text: "That's that part again. Your score hasn't changed. Go back to your report when you're ready.", mood: "happy" };
export const WELCOME_BACK: Say = { text: "Welcome back! Everything is just as you left it.", mood: "happy", gesture: "wave" };

/** A line, for the shared guide (lib/labs/core/guide.ts). */
export const asLine = <S>(l: Say): Line<Bench<S>> => ({ ...l });

/** The whole script: the opening, then every step. `again`: one part practiced again after handing in. */
export const scriptOf = <S, N>(briefing: Briefing, opening: readonly Say[], steps: readonly AnyStep<S, N>[], again = false): Script<Bench<S>> => ({
  briefing,
  steps: [
    { id: "opening", say: opening.map((l) => asLine<S>(l)) },
    ...steps.map((s) => ({
      id: s.id,
      say: s.say.map((l) => asLine<S>(l)),
      task: { label: s.task, done: (b: Bench<S>) => b.done.includes(s.id), line: asLine<S>(s.line) },
      then: s.then?.map((l) => asLine<S>(l)),
      skip: (b: Bench<S>) => b.done.includes(s.id),
    })),
    // Never done here: handing in ends the run.
    { id: "hand-in", say: [], task: { label: again ? "Go back to your report" : "Hand in", done: () => false, line: asLine<S>(again ? PART_DONE : ALL_DONE) } },
  ],
  interjections: [],
});

// ---------------------------------------------------------------- writing steps

export const happy = (text: string): Say => ({ text, mood: "happy" });
export const excited = (text: string): Say => ({ text, mood: "excited", gesture: "cheer" });
export const show = (text: string, at = "viewer"): Say => ({ text, mood: "confident", gesture: "point", at });
export const focused = (text: string): Say => ({ text, mood: "focused" });
export const thinking = (text: string): Say => ({ text, mood: "thinking", gesture: "think" });
