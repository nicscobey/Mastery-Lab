import { evaluate } from "@/lib/calculator";
import type { Applied, ModelEvent, Refused } from "../core/model";
import { MOST, NAMES, same, signed, type Counts, type Particle } from "./atoms";
import { whatsOff, type Field, type LabStep } from "./steps";

// The atom builder, as a pure model: what's in it, what the student has
// recorded, and which steps are done. The page asks `apply`, then shows what
// it says. Steps are done for good, in order.

export type Answer = {
  /** As written on the card (empty: the student asked to be shown how). */
  given: string;
  right: boolean;
  /** Wrong tries before this. */
  misses: number;
  /** What the mistake was (null once it's right, unless it's a mystery). */
  help: string | null;
};
export type Bench = {
  counts: Counts;
  /** The last particle added (1) or taken away (−1): what the displays point out. */
  last: { what: Particle; by: 1 | -1 } | null;
  /** Steps finished, in order. */
  done: string[];
  /** Steps whose atom has been put in the builder. */
  loaded: string[];
  /** By step, then field. */
  answers: Record<string, Record<string, Answer>>;
  /** "Check my atom": wrong checks by step, and what the last one found. */
  checks: Record<string, { misses: number; help: string | null; /** Asked for, not from a check. */ shown?: boolean }>;
};

export type Action =
  | { type: "add"; what: Particle }
  | { type: "remove"; what: Particle }
  /** The step's own atom goes in. */
  | { type: "load" }
  | { type: "check_atom" }
  /** The card's boxes, by field, as typed or chosen. */
  /** Show me how: the help, without a wrong try first. */
  | { type: "show" }
  | { type: "answer"; given: Record<string, string> }
  /** Free play: empty the builder. */
  | { type: "clear" };

export type Refusal = "full" | "none_left" | "card_first" | "blank" | "no_sign" | "not_a_number" | "not_a_symbol" | "nothing_to_check";

export const initialBench = (): Bench => ({ counts: { p: 0, n: 0, e: 0 }, last: null, done: [], loaded: [], answers: {}, checks: {} });

/** The step the bench is on (undefined: all done, or free play with no steps). */
export const stepOf = (steps: readonly LabStep[], b: Bench): LabStep | undefined => steps.find((s) => !b.done.includes(s.id));
/** The builder is locked while a card is being filled in: the atom is what the card asks about. */
export const isLocked = (step: LabStep | undefined) => !!step?.fields;

const refuse = (refused: Refusal): Refused<Refusal> => ({ refused, events: [] });
/** Did this step take a wrong try, or help? */
const stumbled = (b: Bench, id: string) => (b.checks[id]?.misses ?? 0) > 0 || Object.values(b.answers[id] ?? {}).some((a) => a.misses > 0);
/** Done; and if it went right the first time, so is the second one like it. */
const finish = (steps: readonly LabStep[], b: Bench, step: LabStep): Bench => ({
  ...b,
  done: [...b.done, step.id, ...(stumbled(b, step.id) ? [] : steps.filter((s) => s.again === step.id).map((s) => s.id))],
});

const isRight = (f: Field, given: string) => (f.kind === "decimal" ? Math.abs(Number(given) - Number(f.right)) <= f.within + 1e-9 : given === f.right);

/** What was typed, as the card writes it: "+2" for 2+, "−1" for -1, "15" for 015, "Na" for na. Null: it can't be read. */
export function tidy(field: Field, typed: string): string | "no_sign" | null {
  const text = typed.trim().replace(/[-–—⁻]/g, "−").replace(/⁺/g, "+");
  if (field.kind === "choice") return text === "" ? null : typed;
  if (field.kind === "symbol") return /^[a-z]{1,2}$/i.test(text) ? text[0].toUpperCase() + text.slice(1).toLowerCase() : null;
  if (field.kind === "decimal") {
    const n = text.replace(",", ".").replace(/\s*amu$/i, "");
    if (/^(\d{1,5}(\.\d*)?|\.\d+)$/.test(n)) return n;
    // A sum, worked out by the student calculator's own arithmetic.
    const sum = evaluate(n.replace(/x/gi, "×"));
    return !sum.ok || !(sum.value >= 0 && sum.value < 1e5) ? null : String(Number(sum.value.toPrecision(5)));
  }
  if (field.kind === "number") return /^\d{1,3}$/.test(text) ? String(Number(text)) : null;
  // A charge: the sign before or after, a bare sign for 1, and 0 without one.
  if (/^[+−]?0$/.test(text)) return "0";
  const m = /^([+−])(\d{0,2})$/.exec(text) ?? /^(\d{0,2})([+−])$/.exec(text);
  if (!m) return /^\d{1,2}$/.test(text) ? "no_sign" : null;
  const sign = m[1] === "+" || m[1] === "−" ? m[1] : m[2];
  const size = Number((sign === m[1] ? m[2] : m[1]) || "1");
  return signed(sign === "+" ? size : -size);
}

export function apply(steps: readonly LabStep[], b: Bench, a: Action): Applied<Bench> | Refused<Refusal> {
  const step = stepOf(steps, b);
  const events: ModelEvent[] = [];
  switch (a.type) {
    case "add":
    case "remove": {
      if (isLocked(step)) return refuse("card_first");
      const by = a.type === "add" ? 1 : -1;
      const now = b.counts[a.what] + by;
      if (now < 0) return refuse("none_left");
      if (now > MOST[a.what]) return refuse("full");
      let state: Bench = { ...b, counts: { ...b.counts, [a.what]: now }, last: { what: a.what, by } };
      events.push({ type: "particle_moved", detail: { what: a.what, by } });
      if (step?.goal && same(state.counts, step.goal)) {
        state = finish(steps, state, step);
        events.push({ type: "step_done", detail: { step: step.id } });
      }
      // The note stays, brought up to date, until what it's about is put right.
      else if (step?.build && b.checks[step.id]?.help) {
        const t = step.build;
        const fixing = (["p", "n", "e"] as const).find((k) => b.counts[k] !== t[k]);
        const help = fixing && now !== t[fixing] && a.what === fixing ? whatsOff(t, state.counts, step.card?.show === "named") : fixing && a.what !== fixing ? b.checks[step.id].help : null;
        state = { ...state, checks: { ...state.checks, [step.id]: { ...state.checks[step.id], help } } };
      }
      return { state, events };
    }
    case "load": {
      if (!step?.load || b.loaded.includes(step.id)) return { state: b, events };
      return { state: { ...b, counts: { ...step.load }, last: null, loaded: [...b.loaded, step.id] }, events };
    }
    case "check_atom": {
      if (!step?.build) return refuse("nothing_to_check");
      const help = whatsOff(step.build, b.counts, step.card?.show === "named");
      const misses = (b.checks[step.id]?.misses ?? 0) + (help ? 1 : 0);
      const state = { ...b, checks: { ...b.checks, [step.id]: { misses, help } } };
      events.push({ type: "answer_checked", detail: { id: step.id, right: !help } });
      return { state: help ? state : finish(steps, state, step), events };
    }
    case "show": {
      // A second one like it shows how the first one worked instead (lookBack).
      if (step?.again) return refuse("nothing_to_check");
      if (step?.build) {
        const help = whatsOff(step.build, b.counts, step.card?.show === "named");
        const misses = (b.checks[step.id]?.misses ?? 0) + 1;
        return { state: { ...b, checks: { ...b.checks, [step.id]: { misses, help: help ?? "It matches. Press Check my atom.", shown: true } } }, events };
      }
      if (!step?.fields || step.final) return refuse("nothing_to_check");
      const next = { ...b.answers[step.id] };
      for (const f of step.fields) if (!next[f.id]?.right) next[f.id] = { given: "", right: false, misses: (next[f.id]?.misses ?? 0) + 1, help: f.help("") };
      events.push({ type: "help_shown", detail: { step: step.id } });
      return { state: { ...b, answers: { ...b.answers, [step.id]: next } }, events };
    }
    case "answer": {
      if (!step?.fields) return refuse("nothing_to_check");
      const was = b.answers[step.id] ?? {};
      const next: Record<string, Answer> = { ...was };
      for (const f of step.fields) {
        if (was[f.id]?.right) continue;
        const given = tidy(f, a.given[f.id] ?? "");
        if (given === "no_sign") return refuse("no_sign");
        if (given === null) return refuse((a.given[f.id] ?? "").trim() === "" ? "blank" : f.kind === "symbol" ? "not_a_symbol" : "not_a_number");
        const right = isRight(f, given);
        next[f.id] = { given, right, misses: (was[f.id]?.misses ?? 0) + (right ? 0 : 1), help: right ? null : f.help(given) };
        events.push({ type: "answer_checked", detail: { id: `${step.id}.${f.id}`, given, right } });
      }
      const state = { ...b, answers: { ...b.answers, [step.id]: next } };
      const over = step.final || step.fields.every((f) => next[f.id].right);
      return { state: over ? finish(steps, state, step) : state, events };
    }
    case "clear":
      return { state: { ...b, counts: { p: 0, n: 0, e: 0 }, last: null }, events };
  }
}

/** Why the builder won't, in words. */
export function refusalText(no: Refusal, what?: Particle): string {
  switch (no) {
    case "full":
      return `That's all the ${what ? NAMES[what].many : "particles"} this table holds. It stops at calcium, element 20.`;
    case "none_left":
      return `There are no ${what ? NAMES[what].many : "particles"} left to take away.`;
    case "card_first":
      return "Finish the card first. It's asking about the atom that's on the table now.";
    case "blank":
      return "Fill in every part of the card first, then check it.";
    case "no_sign":
      return "Put the sign in too: + or −. A charge of 2 could be +2 or −2.";
    case "not_a_number":
      return "I can't read one of those. Use numbers, like 15 or 10.81, or a calculation, like 2 * 3.5. A charge needs its sign, like +2.";
    case "not_a_symbol":
      return "A symbol is just one or two letters, like He for helium. Find the element's box on the periodic table and copy its big letters.";
    case "nothing_to_check":
      return "There's nothing to check just now.";
  }
}

// ---------------------------------------------------------------- the results

export type Result = { step: string; task: string; label: string; given: string; right: boolean; correct: string; help: string | null };

/** The mystery questions: every box, right or not. */
export function results(steps: readonly LabStep[], b: Bench): Result[] {
  return steps
    .filter((s) => s.final)
    .flatMap((s) =>
      (s.fields ?? []).map((f) => {
        const a = b.answers[s.id]?.[f.id];
        return { step: s.id, task: s.task, label: f.label, given: a?.given ?? "", right: a?.right ?? false, correct: f.right, help: a?.help ?? null };
      }),
    );
}
/** Practice steps that took a wrong try or help. */
export const stumbles = (steps: readonly LabStep[], b: Bench): LabStep[] => steps.filter((s) => !s.final && stumbled(b, s.id));
/** Of those, the ones to look at again: the second one like it didn't go right the first time either. `fixed`: it did. */
export function secondTries(steps: readonly LabStep[], b: Bench): { fixed: LabStep[]; look: LabStep[] } {
  const twins = stumbles(steps, b).flatMap((s) => steps.filter((t) => t.again === s.id));
  return { fixed: twins.filter((t) => !stumbled(b, t.id)), look: twins.filter((t) => stumbled(b, t.id)) };
}
