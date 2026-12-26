import type { Applied, ModelEvent, Refused } from "../core/model";
import { MOST_DOMAINS, dipolesOf, facingOf, moleculeOf, sameDomains, type Arrow, type Domains, type El } from "./chem";
import { onStage, type Stage } from "./stage";
import { PARTS, arrowsOff, domainsOff, type Field, type LabStep, type PartId } from "./steps";

// The molecule bench, as a pure model: what's in the viewer, what the
// student has done to it and recorded, and which steps are done. The page
// asks `apply`, then shows what it says. Steps are done for good, in order.

export type Answer = {
  /** As written on the card. */
  given: string;
  right: boolean;
  /** Wrong tries before this. */
  misses: number;
  /** Asked "Show me how": `help` says how, not what went wrong. */
  shown?: boolean;
  /** What the mistake was (null once it's right). */
  help: string | null;
};
export type Bench = {
  stage: Stage;
  /** The last domain added (1) or taken away (−1): what the displays point out. */
  last: { what: keyof Domains; by: 1 | -1 } | null;
  /** Steps finished, in order. */
  done: string[];
  /** Steps whose own stage has been set. */
  loaded: string[];
  /** By step, then field. */
  answers: Record<string, Record<string, Answer>>;
  /** "Check": wrong checks by step, and what the last one found. */
  checks: Record<string, { misses: number; help: string | null }>;
};

export type Action =
  | { type: "add"; what: keyof Domains }
  | { type: "remove"; what: keyof Domains }
  /** The right-hand atom of the bond. */
  | { type: "swap"; to: El }
  /** A bond's arrow: none, then toward the outer atom, then toward the center. */
  | { type: "arrow"; bond: number }
  | { type: "field"; on: boolean }
  /** The second molecule, a quarter turn. */
  | { type: "turn" }
  | { type: "heat" }
  /** The step's own stage. */
  | { type: "load" }
  /** Check the shape built, or the arrows drawn. */
  | { type: "check" }
  /** The card's boxes, by field, as typed or chosen. */
  | { type: "answer"; given: Record<string, string> }
  /** "Show me how": how to work out each box that isn't right yet. */
  | { type: "how" }
  /** Free play: put something else in the viewer. */
  | { type: "show"; stage: Stage };

export type Refusal = "full" | "none_left" | "card_first" | "not_here" | "face_first" | "not_yet" | "blank" | "not_a_number";

export const initialBench = (): Bench => ({ stage: onStage.shape(), last: null, done: [], loaded: [], answers: {}, checks: {} });

/** A kept run, picked up after the lab gained steps: any new one before the last step finished counts as done. */
export function caughtUp(steps: readonly LabStep[], b: Bench): Bench {
  const last = steps.findLastIndex((s) => b.done.includes(s.id));
  return { ...b, done: steps.slice(0, last + 1).map((s) => s.id) };
}
/** The step the bench is on (undefined: all done, or free play with no steps). */
export const stepOf = (steps: readonly LabStep[], b: Bench): LabStep | undefined => steps.find((s) => !b.done.includes(s.id));
/** Locked while a card is being filled in: what's in the viewer is what the card asks about. */
export const isLocked = (step: LabStep | undefined) => !!step?.fields;

const refuse = (refused: Refusal): Refused<Refusal> => ({ refused, events: [] });
const missed = (b: Bench, id: string) => (b.checks[id]?.misses ?? 0) > 0 || Object.values(b.answers[id] ?? {}).some((a) => a.misses > 0);
/** Done, and past any "one more like it" that this student doesn't need. */
function finish(steps: readonly LabStep[], b: Bench, step: LabStep): Bench {
  const done = [...b.done, step.id];
  for (const next of steps.slice(steps.indexOf(step) + 1)) {
    if (!next.again || next.again.some((id) => missed(b, id))) break;
    done.push(next.id);
  }
  return { ...b, done };
}

const isRight = (f: Field, given: string) => (f.kind === "decimal" ? Math.abs(Number(given) - Number(f.right)) <= 0.0051 : given === f.right);

/** What was typed, as the card writes it. Null: it can't be read. */
export function tidy(field: Field, typed: string): string | null {
  const text = typed.trim();
  if (field.kind === "choice") return text === "" ? null : typed;
  if (field.kind === "number") return /^\d{1,2}$/.test(text) ? String(Number(text)) : null;
  const n = text.replace(",", ".");
  return /^(\d{1,2}(\.\d*)?|\.\d+)$/.test(n) ? n : null;
}

/** Whether the step's thing to do has been done. */
function reached(step: LabStep, s: Stage): boolean {
  const need = step.need;
  if (!need) return false;
  switch (need.to) {
    case "build":
      return s.kind === "shape" && sameDomains(s.domains, need.domains);
    case "swap":
      return s.kind === "bond" && s.right === need.right;
    case "field":
      return s.kind === "molecule" && s.field;
    case "face":
      return s.kind === "pair" && facingOf(moleculeOf(s.id), s.turn) === "opposite";
    case "heat":
      return s.kind === "pair" && s.heated;
  }
}

export function apply(steps: readonly LabStep[], b: Bench, a: Action): Applied<Bench> | Refused<Refusal> {
  const step = stepOf(steps, b);
  const guided = steps.length > 0;
  const events: ModelEvent[] = [];
  const s = b.stage;
  /** The stage as it's changed to; the step is done if that's what it needed. */
  const changed = (stage: Stage, last: Bench["last"] = null): Applied<Bench> => {
    let state: Bench = { ...b, stage, last };
    events.push({ type: "stage_changed", detail: { by: a.type } });
    if (step && reached(step, stage)) {
      state = finish(steps, state, step);
      events.push({ type: "step_done", detail: { step: step.id } });
    }
    // Changed since the last check: its note no longer fits.
    else if (step && state.checks[step.id]?.help) state = { ...state, checks: { ...state.checks, [step.id]: { ...state.checks[step.id], help: null } } };
    return { state, events };
  };
  switch (a.type) {
    case "add":
    case "remove": {
      if (s.kind !== "shape") return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      const by = a.type === "add" ? 1 : -1;
      if (by === 1 && s.domains.atoms + s.domains.pairs >= MOST_DOMAINS) return refuse("full");
      if (by === -1 && s.domains[a.what] === 0) return refuse("none_left");
      return changed({ kind: "shape", domains: { ...s.domains, [a.what]: s.domains[a.what] + by } }, { what: a.what, by });
    }
    case "swap":
      if (s.kind !== "bond") return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      return changed({ ...s, right: a.to });
    case "arrow": {
      if (s.kind !== "molecule" || a.bond >= s.arrows.length) return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      // The arrows are part of the step that draws them: once checked, they stay.
      if (guided && step?.check?.what !== "arrows") return refuse("not_yet");
      const next: Arrow = s.arrows[a.bond] === 0 ? 1 : s.arrows[a.bond] === 1 ? -1 : 0;
      return changed({ ...s, arrows: s.arrows.map((v, i) => (i === a.bond ? next : v)) });
    }
    case "field":
      if (s.kind !== "molecule") return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      if (guided && step?.need?.to !== "field") return refuse("not_yet");
      return changed({ ...s, field: a.on });
    case "turn":
      if (s.kind !== "pair") return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      if (guided && step?.need?.to !== "face") return refuse("not_yet");
      return changed({ ...s, turn: (s.turn + 1) % 4, heated: false });
    case "heat": {
      if (s.kind !== "pair" || moleculeOf(s.id).boils === undefined) return refuse("not_here");
      if (isLocked(step)) return refuse("card_first");
      if (!["opposite", "none"].includes(facingOf(moleculeOf(s.id), s.turn))) return refuse("face_first");
      if (guided && step?.need?.to !== "heat") return refuse("not_yet");
      // Warming a pair that's apart starts again from cold.
      return changed({ ...s, heated: guided ? true : !s.heated });
    }
    case "load": {
      if (!step?.load || b.loaded.includes(step.id)) return { state: b, events };
      return { state: { ...b, stage: step.load, last: null, loaded: [...b.loaded, step.id] }, events };
    }
    case "check": {
      if (!step?.check) return refuse("not_here");
      const help =
        step.check.what === "domains" ? (s.kind === "shape" ? domainsOff(step.check.domains, s.domains, step.check.of) : "") : s.kind === "molecule" ? arrowsOff(moleculeOf(s.id), s.arrows) : "";
      const misses = (b.checks[step.id]?.misses ?? 0) + (help === null ? 0 : 1);
      const state = { ...b, checks: { ...b.checks, [step.id]: { misses, help } } };
      events.push({ type: "answer_checked", detail: { id: step.id, right: help === null } });
      return { state: help === null ? finish(steps, state, step) : state, events };
    }
    case "answer": {
      if (!step?.fields) return refuse("not_here");
      const was = b.answers[step.id] ?? {};
      const next: Record<string, Answer> = { ...was };
      for (const f of step.fields) {
        if (was[f.id]?.right) continue;
        const given = tidy(f, a.given[f.id] ?? "");
        if (given === null) return refuse((a.given[f.id] ?? "").trim() === "" ? "blank" : "not_a_number");
        const right = isRight(f, given);
        next[f.id] = { given, right, misses: (was[f.id]?.misses ?? 0) + (right ? 0 : 1), help: right ? null : f.help(given) };
        events.push({ type: "answer_checked", detail: { id: `${step.id}.${f.id}`, given, right } });
      }
      const over = step.final || step.fields.every((f) => next[f.id].right);
      let state: Bench = { ...b, answers: { ...b.answers, [step.id]: next } };
      if (over) state = finish(steps, state, step);
      // Once it's answered, the viewer shows it: the arrows, and the molecule in the field.
      if (over && step.prove && s.kind === "molecule") state = { ...state, stage: { ...s, arrows: dipolesOf(moleculeOf(s.id)), field: true } };
      return { state, events };
    }
    case "how": {
      if (!step?.fields || step.final) return refuse("not_here");
      const next: Record<string, Answer> = { ...b.answers[step.id] };
      for (const f of step.fields) {
        const was = next[f.id];
        // Looking counts as one miss, however often it's looked at.
        if (!was?.right) next[f.id] = { given: "", right: false, misses: Math.max(1, was?.misses ?? 0), help: f.how ?? f.help(""), shown: true };
      }
      return { state: { ...b, answers: { ...b.answers, [step.id]: next } }, events };
    }
    case "show":
      return { state: { ...b, stage: a.stage, last: null }, events };
  }
}

/** Why it won't, in words. */
export function refusalText(no: Refusal, a: Action): string {
  switch (no) {
    case "full":
      return "Four domains is all this one holds. Take one away first.";
    case "none_left":
      return `There are no ${"what" in a && a.what === "pairs" ? "lone pairs" : "atoms"} left to take away.`;
    case "card_first":
      return "Finish the card first. It's asking about what's in the viewer now.";
    case "face_first":
      return "They aren't holding on to each other yet. Turn the right molecule until opposite charges face.";
    case "not_yet":
      return "Not just yet. Do the task at the top left first.";
    case "not_here":
      return "There's nothing to use that on just now.";
    case "blank":
      return "Fill in every part of the card first, then check it.";
    case "not_a_number":
      return "I can't read one of those. Use a number, like 4 or 0.96.";
  }
}

// ---------------------------------------------------------------- the results

export type Result = { step: string; label: string; given: string; right: boolean; correct: string; help: string | null };

/** The mystery questions: every box, right or not. */
export function results(steps: readonly LabStep[], b: Bench): Result[] {
  return steps
    .filter((s) => s.final)
    .flatMap((s) =>
      (s.fields ?? []).map((f) => {
        const a = b.answers[s.id]?.[f.id];
        return { step: s.id, label: f.label, given: a?.given ?? "", right: a?.right ?? false, correct: f.right, help: a?.help ?? null };
      }),
    );
}
/** Practice steps that took more than one try, for "worth another look". */
export const stumbles = (steps: readonly LabStep[], b: Bench): LabStep[] =>
  steps.filter((s) => !s.final && missed(b, s.id));
/** The parts worth practicing again: one that took more than one try, or that a missed mystery question is about. */
export function partsToRepeat(steps: readonly LabStep[], b: Bench): PartId[] {
  const parts = new Set<PartId | undefined>([...stumbles(steps, b).map((s) => s.part), ...steps.filter((s) => s.final && results([s], b).some((r) => !r.right)).map((s) => s.tests)]);
  return PARTS.map((p) => p.id).filter((id) => parts.has(id));
}
