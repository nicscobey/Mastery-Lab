import type { Applied, ModelEvent, Refused } from "../core/model";
import { SUBSTANCES, molesOf, sci, three, type SubstanceId } from "./substances";
import { CLOSE_G, whatsOff, type Field, type LabStep } from "./steps";

// The mole conversions bench, as a pure model: what's in the weigh boat,
// what the student has recorded, and which steps are done. The page asks
// `apply`, then shows what it says. Steps are done for good, in order.

/** What one press adds: about this many grams. */
export const SIZES = { scoop: 10, spoon: 1, pinch: 0.1 } as const;
export type Size = keyof typeof SIZES;
export const BOAT_G = 2.31;
/** All the weigh boat holds, in grams. */
export const MOST_G = 120;

export type Answer = {
  /** As written on the card. */
  given: string;
  right: boolean;
  /** Wrong tries before this. */
  misses: number;
  /** What the mistake was (null once it's right, unless it counted). */
  help: string | null;
  /** Wrong only because something before it is: fix that first. */
  later?: boolean;
};
export type Sample = { of: SubstanceId; grams: number };
export type Bench = {
  goggles: boolean;
  tared: boolean;
  /** In the boat (null: it's empty). */
  boat: Sample | null;
  /** How many times something was added or taken out: no two scoops are quite the same. */
  moves: number;
  /** The last thing moved: what the scoop is drawn carrying. */
  last: { of: SubstanceId; size: Size; by: 1 | -1 } | null;
  /** Steps finished, in order. */
  done: string[];
  /** Steps whose sample has been put in the boat. */
  loaded: string[];
  /** By step, then field. */
  answers: Record<string, Record<string, Answer>>;
  /** "Check my sample": wrong checks by step, and what the last one found. */
  checks: Record<string, { misses: number; help: string | null }>;
  /** Practice cards whose working was shown on request. (Left out of runs kept before there was one.) */
  shown?: string[];
  /** What was in the boat as a step was finished. */
  recorded: Record<string, Sample>;
};

export type Action =
  | { type: "goggles" }
  | { type: "tare" }
  | { type: "add"; of: SubstanceId; size: Size }
  | { type: "remove"; size: Size }
  | { type: "empty" }
  /** The step's own sample goes in. */
  | { type: "load" }
  | { type: "check_sample" }
  /** The card's boxes, by field, as typed or chosen. */
  /** Show how this practice question works. */
  | { type: "show_me" }
  | { type: "answer"; given: Record<string, string> };

export type Refusal = "full" | "none_left" | "card_first" | "mixed" | "goggles_first" | "tare_first" | "blank" | "not_a_number" | "sci_blank" | "sci_form" | "nothing_to_check";

/** `ready`: free play, with goggles on and the balance at zero. */
export const initialBench = (ready = false): Bench => ({ goggles: ready, tared: ready, boat: null, moves: 0, last: null, done: [], loaded: [], answers: {}, checks: {}, recorded: {} });

/** Did a step take more than one try, or being shown how? */
export const missed = (id: string, b: Bench) => (b.checks[id]?.misses ?? 0) > 0 || (b.shown ?? []).includes(id) || Object.values(b.answers[id] ?? {}).some((a) => a.misses > 0);
/** Finished, or one more of something the student got the first time. */
export const isDone = (s: LabStep, b: Bench) => b.done.includes(s.id) || (s.again !== undefined && b.done.includes(s.again) && !missed(s.again, b));
/** A practice question the student can ask to be shown. */
export const canShow = (steps: readonly LabStep[], s: LabStep) => !s.final && (s.again !== undefined || steps.some((x) => x.again === s.id));
/** Ready to do the challenge again: everything before it stays done. */
export function redoChallenge(steps: readonly LabStep[], b: Bench): Bench {
  const finals = new Set(steps.filter((s) => s.final).map((s) => s.id));
  const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([id]) => !finals.has(id)));
  return { ...b, boat: null, last: null, done: b.done.filter((id) => !finals.has(id)), loaded: b.loaded.filter((id) => !finals.has(id)), answers: keep(b.answers), checks: keep(b.checks), recorded: keep(b.recorded) };
}

/** The step the bench is on (undefined: all done, or free play with no steps). */
export const stepOf = (steps: readonly LabStep[], b: Bench): LabStep | undefined => steps.find((s) => !isDone(s, b));
/** The sample stays as it is while a card is being filled in: it's what the card asks about. */
export const isLocked = (step: LabStep | undefined) => !!step?.fields;

export const gramsIn = (b: Bench) => b.boat?.grams ?? 0;
/** What the balance's display reads. */
export const balanceText = (b: Bench) => (gramsIn(b) + (b.tared ? 0 : BOAT_G)).toFixed(2);

const refuse = (refused: Refusal): Refused<Refusal> => ({ refused, events: [] });
const finish = (b: Bench, step: LabStep): Bench => ({ ...b, done: [...b.done, step.id], recorded: b.boat ? { ...b.recorded, [step.id]: b.boat } : b.recorded });

/** A little more or less than the size says, the same way each time a run is played: −1 to 1. */
const wobble = (n: number) => {
  const x = Math.sin(n * 127.1 + 31.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};
const to2 = (n: number) => Math.round(n * 100) / 100;
export const amountMoved = (size: Size, moves: number) => to2(SIZES[size] * (1 + wobble(moves) * 0.08));

/** A number as typed: "13.5 g", ".25", "1,204". Null: it can't be read. */
export function readNumber(typed: string): string | null {
  const text = typed.trim();
  const n = (/^[1-9]\d{0,2}(,\d{3})+(?!\d)/.test(text) ? text.replaceAll(",", "") : text)
    .replace(",", ".")
    .replace(/\s*(g\/mol|grams?|g|moles?|mol)$/i, "");
  return /^(\d{1,7}(\.\d*)?|\.\d+)$/.test(n) ? n : null;
}

/** What was typed, as the card keeps it, or why it can't be checked. Scientific notation comes as "1.81e23". */
export function tidy(field: Field, typed: string): { ok: string } | { no: Refusal } {
  if (field.kind === "choice" || field.kind === "factor") return typed ? { ok: typed } : { no: "blank" };
  if (field.kind === "number") {
    if (!typed.trim()) return { no: "blank" };
    const n = readNumber(typed);
    return n ? { ok: n } : { no: "not_a_number" };
  }
  const [c = "", e = ""] = typed.split("e").map((t) => t.trim());
  if (!c && !e) return { no: "blank" };
  if (!c || !e) return { no: "sci_blank" };
  const n = readNumber(c);
  const power = /^[-–−]?\d{1,3}$/.test(e) ? Number(e.replace(/[–−]/, "-")) : null;
  if (!n || power === null) return { no: "not_a_number" };
  if (Number(n) < 1 || Number(n) >= 10) return { no: "sci_form" };
  return { ok: `${n}e${power}` };
}

const isRight = (f: Field, given: string) => (f.kind === "number" || f.kind === "sci" ? Math.abs(Number(given) - f.value) <= f.value * (f.kind === "number" ? f.within : 0.006) * (1 + 1e-9) : given === f.right);

export function apply(steps: readonly LabStep[], b: Bench, a: Action): Applied<Bench> | Refused<Refusal> {
  const step = stepOf(steps, b);
  const events: ModelEvent[] = [];
  switch (a.type) {
    case "goggles": {
      const state = { ...b, goggles: true };
      return { state: step?.press === "goggles" ? finish(state, step) : state, events };
    }
    case "tare": {
      if (!b.goggles) return refuse("goggles_first");
      // With something in the boat, taring would hide it: nothing here needs that.
      const state = { ...b, tared: true };
      return { state: step?.press === "tare" ? finish(state, step) : state, events };
    }
    case "add":
    case "remove": {
      if (!b.goggles) return refuse("goggles_first");
      if (!b.tared) return refuse("tare_first");
      if (isLocked(step)) return refuse("card_first");
      if (a.type === "remove" && !b.boat) return refuse("none_left");
      if (a.type === "add" && b.boat && b.boat.of !== a.of) return refuse("mixed");
      const of = a.type === "add" ? a.of : b.boat!.of;
      const by = a.type === "add" ? 1 : -1;
      const grams = to2(Math.max(0, gramsIn(b) + by * amountMoved(a.size, b.moves + 1)));
      if (grams > MOST_G) return refuse("full");
      let state: Bench = { ...b, boat: grams > 0 ? { of, grams } : null, moves: b.moves + 1, last: { of, size: a.size, by } };
      events.push({ type: "sample_changed", detail: { of, size: a.size, by } });
      if (step?.fill === of && Math.abs(grams - molesToGrams(of, 1)) <= CLOSE_G + 0.005) {
        state = finish(state, step);
        events.push({ type: "step_done", detail: { step: step.id } });
      }
      // Changed since the last check: its note no longer fits.
      else if (step && state.checks[step.id]?.help) state = { ...state, checks: { ...state.checks, [step.id]: { ...state.checks[step.id], help: null } } };
      return { state, events };
    }
    case "empty": {
      if (isLocked(step)) return refuse("card_first");
      return { state: { ...b, boat: null, last: null, checks: step && b.checks[step.id] ? { ...b.checks, [step.id]: { ...b.checks[step.id], help: null } } : b.checks }, events };
    }
    case "load": {
      if (!step?.load || b.loaded.includes(step.id)) return { state: b, events };
      return { state: { ...b, boat: step.load === "empty" ? null : { ...step.load }, last: null, loaded: [...b.loaded, step.id] }, events };
    }
    case "check_sample": {
      if (!step?.weigh) return refuse("nothing_to_check");
      // A challenge gets one check: an empty boat isn't an answer yet.
      if (step.final && !b.boat) return refuse("blank");
      const help = whatsOff(step.weigh, b.boat?.of ?? null, gramsIn(b), step.final);
      const misses = (b.checks[step.id]?.misses ?? 0) + (help ? 1 : 0);
      const state = { ...b, checks: { ...b.checks, [step.id]: { misses, help } } };
      events.push({ type: "answer_checked", detail: { id: step.id, right: !help } });
      return { state: help && !step.final ? state : finish(state, step), events };
    }
    case "show_me": {
      if (!step?.fields || !canShow(steps, step)) return refuse("nothing_to_check");
      return { state: { ...b, shown: [...new Set([...(b.shown ?? []), step.id])] }, events };
    }
    case "answer": {
      if (!step?.fields) return refuse("nothing_to_check");
      const was = b.answers[step.id] ?? {};
      const next: Record<string, Answer> = { ...was };
      for (const f of step.fields(b)) {
        if (was[f.id]?.right) continue;
        const read = tidy(f, a.given[f.id] ?? "");
        if ("no" in read) return refuse(read.no);
        const right = isRight(f, read.ok);
        next[f.id] = { given: read.ok, right, misses: (was[f.id]?.misses ?? 0) + (right ? 0 : 1), help: right ? null : f.help(read.ok) };
        events.push({ type: "answer_checked", detail: { id: `${step.id}.${f.id}`, given: read.ok, right } });
      }
      // In practice, one thing at a time: a number built on a mistake isn't given away, the mistake is.
      if (!step.final) {
        const fields = step.fields(b);
        fields.forEach((f, i) => {
          if (next[f.id].right || f.kind === "choice" || f.kind === "factor") return;
          const wrong = fields.slice(0, i).filter((x) => !next[x.id].right && x.kind !== "choice");
          const why = wrong.some((x) => x.kind === "factor") ? "Fix the conversion factor first. Then do the math again." : f.id === "molar" && wrong.length ? "Fix the numbers above first. Then add them." : wrong.length ? "This uses your answer from step 1, so fix that first. Then do this one again." : null;
          if (why) next[f.id] = { ...next[f.id], help: why, later: true };
        });
      }
      const state = { ...b, answers: { ...b.answers, [step.id]: next } };
      const over = step.final || step.fields(b).every((f) => next[f.id].right);
      return { state: over ? finish(state, step) : state, events };
    }
  }
}
const molesToGrams = (of: SubstanceId, mol: number) => mol / molesOf(SUBSTANCES[of], 1);

/** Why the bench won't, in words. */
export function refusalText(no: Refusal): string {
  switch (no) {
    case "full":
      return `That's all this weigh boat holds, about ${MOST_G} g.`;
    case "none_left":
      return "The boat is empty, so there's nothing to take out.";
    case "card_first":
      return "Finish the card first. It's asking about the sample that's in the boat now.";
    case "mixed":
      return "Don't mix samples! Empty the boat first, then add this one.";
    case "goggles_first":
      return "Goggles first. Click them to put them on.";
    case "tare_first":
      return "Press Tare first. The balance is still counting the weigh boat's mass.";
    case "blank":
      return "Fill in every part of this first, then check it.";
    case "sci_blank":
      return "Scientific notation needs both boxes: the first number, and the exponent on the 10.";
    case "sci_form":
      return "In scientific notation, the first number is at least 1 and less than 10, like 3.01 × 10²³. Move the decimal point, and change the exponent to match.";
    case "not_a_number":
      return "I can't read one of those. Use numbers only, like 13.5.";
    case "nothing_to_check":
      return "There's nothing to check just now.";
  }
}

/** An answer as it's shown: "1.81 × 10²³", "13.5 g". */
export function shown(f: Field, given: string): string {
  if (!given) return "";
  if (f.kind === "sci") {
    const [c, e] = given.split("e");
    return `${c} × 10${sci(Number(`1e${e}`)).split("× 10")[1]} ${f.unit}`;
  }
  return f.kind === "number" ? `${given} ${f.unit}` : given;
}

// ---------------------------------------------------------------- the results

export type Result = { step: string; label: string; given: string; right: boolean; correct: string; help: string | null };

/** The challenge: every box and every weighed sample, right or not. */
export function results(steps: readonly LabStep[], b: Bench): Result[] {
  return steps
    .filter((s) => s.final)
    .flatMap((s): Result[] => {
      if (s.weigh) {
        const got = b.recorded[s.id];
        const check = b.checks[s.id];
        return [
          {
            step: s.id,
            label: `${s.weigh.amount} of ${SUBSTANCES[s.weigh.of].name}, weighed out`,
            given: got ? `${got.grams.toFixed(2)} g${got.of === s.weigh.of ? "" : ` of ${SUBSTANCES[got.of].name}`}` : "",
            right: !!check && !check.help,
            correct: `${three(s.weigh.grams)} g`,
            help: check?.help ?? null,
          },
        ];
      }
      return (s.fields?.(b) ?? []).map((f) => {
        const a = b.answers[s.id]?.[f.id];
        return { step: s.id, label: f.label, given: shown(f, a?.given ?? ""), right: a?.right ?? false, correct: shown(f, f.right), help: a?.help ?? null };
      });
    });
}
/** Practice steps that took more than one try, for "worth another look". */
export const stumbles = (steps: readonly LabStep[], b: Bench): LabStep[] =>
  steps.filter((s) => !s.final && missed(s.id, b));
