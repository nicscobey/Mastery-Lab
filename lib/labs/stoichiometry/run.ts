import { isRefused } from "../core/model";
import { initialBench, stoichiometryModel, type Action, type Bench, type Mode, type RefusalReason } from "./model";
import { randomize } from "./randomize";
import { REPLIES } from "./script";
import type { Field, LabStep } from "./lesson";

// A run of the lab: the bench (model.ts), which steps are done, and the
// cards' answers. The page asks `apply`, then shows what it says. Steps are
// done for good, in order.

export type Answer = { given: string; right: boolean; misses: number; help: string | null; /** Left blank to be shown how. */ shown?: boolean; /** Right, carried on from an earlier wrong number. */ note?: string };
export type Run = {
  seed: number;
  bench: Bench;
  done: string[];
  answers: Record<string, Record<string, Answer>>;
  /** Mistakes the bench logged, by kind (for the report). */
  slips: Record<string, number>;
};
export type RunAction = Action | { type: "answer"; given: Record<string, string>; /** "Show me how": blanks are explained. */ show?: boolean };
export type RunRefusal = RefusalReason | "card_first" | "not_now" | "blank" | "not_a_number";

const SLIPS = new Set(["no_goggles", "hot_by_hand", "weighed_hot", "heated_on_high", "reading_rejected", "acid_stopped_early"]);

export const newRun = (seed: number, mode: Mode): Run => ({ seed, bench: initialBench(randomize(seed), mode), done: [], answers: {}, slips: {} });
/** The step the run is on (undefined: all done, or free play). */
export const stepOf = (steps: readonly LabStep[], r: Run) => steps.find((s) => !r.done.includes(s.id));

/** Marks bench steps done, one after another, as far as the bench has got. */
function settle(steps: readonly LabStep[], r: Run): Run {
  let done = r.done;
  for (const s of steps) {
    if (done.includes(s.id)) continue;
    if (!s.done?.(r.bench)) break;
    done = [...done, s.id];
  }
  return done === r.done ? r : { ...r, done };
}
const logged = (r: Run, events: readonly { type: string }[]): Run => {
  const slips = { ...r.slips };
  for (const e of events) if (SLIPS.has(e.type)) slips[e.type] = (slips[e.type] ?? 0) + 1;
  return { ...r, slips };
};

/** A typed number: "0.0238", ".0238", "0,0238", with or without its unit. */
export function tidy(f: Field, typed: string): string | null {
  const text = typed.trim();
  if (f.kind === "choice") return text === "" ? null : text;
  const n = text.replace(",", ".").replace(/\s*(mol|moles|g|grams|%)$/i, "");
  return /^(\d{1,6}(\.\d*)?|\.\d+)$/.test(n) ? n : null;
}
const isRight = (f: Field, given: string) => (f.kind === "number" ? Math.abs(Number(given) - Number(f.right)) <= f.within + 1e-9 : given === f.right);

/** What happened: the run as it is now, and why not if it was refused (a slip is still counted). */
export function apply(steps: readonly LabStep[], r: Run, a: RunAction): { run: Run; refused?: RunRefusal } {
  const step = stepOf(steps, r);
  if (a.type === "answer") {
    if (!step?.fields) return { run: r, refused: "not_now" };
    const was = r.answers[step.id] ?? {};
    const next: Record<string, Answer> = { ...was };
    const typedAll: Record<string, string> = {};
    for (const f of step.fields(r.bench)) {
      if (was[f.id]?.right) continue;
      const typed = a.given[f.id] ?? "";
      if (a.show && typed.trim() === "") {
        next[f.id] = { given: "", right: false, misses: was[f.id]?.misses ?? 0, help: f.help(""), shown: true };
        continue;
      }
      const given = tidy(f, typed);
      if (given === null) return { run: r, refused: typed.trim() === "" ? "blank" : "not_a_number" };
      typedAll[f.id] = given;
      const exact = isRight(f, given);
      const slipped = Object.values(next).some((x) => !x.right);
      const on = exact || !slipped ? null : (f.follows?.(typedAll) ?? null);
      const right = exact || (on !== null && Math.abs(Number(given) - on.right) <= Math.abs(on.right) * 0.0101);
      const shown = was[f.id]?.shown ? { shown: true } : {};
      next[f.id] = { given, right, misses: (was[f.id]?.misses ?? 0) + (right ? 0 : 1), help: right ? null : f.help(given), ...(right && on ? { note: on.note } : {}), ...shown };
    }
    const over = step.final || Object.values(next).every((x) => x.right);
    // Nothing missed: the second problem like it is passed over.
    const second = step.final && Object.values(next).every((x) => x.right && !x.note) ? steps.filter((s) => s.again === step.id).map((s) => s.id) : [];
    return { run: settle(steps, { ...r, answers: { ...r.answers, [step.id]: next }, done: over ? [...r.done, step.id, ...second] : r.done }) };
  }
  if (r.bench.mode === "guided") {
    if (a.type !== "goggles" && !r.bench.goggles) return { run: logged(r, [{ type: "no_goggles" }]), refused: "no_goggles" };
    if (step?.fields) return { run: r, refused: "card_first" };
    if (!step?.allow?.includes(a.type) || (a.type === "move_dish" && a.to !== step.to)) return { run: r, refused: "not_now" };
  }
  const res = stoichiometryModel.apply(r.bench, a);
  if (isRefused(res)) return { run: logged(r, res.events), refused: res.refused };
  return { run: settle(steps, logged({ ...r, bench: res.state }, res.events)) };
}

/** `dt` seconds pass on the bench. */
export function tick(steps: readonly LabStep[], r: Run, dt: number): Run {
  return settle(steps, { ...r, bench: stoichiometryModel.tick(r.bench, null, dt).state });
}

export function refusalText(no: RunRefusal, step: LabStep | undefined): string {
  switch (no) {
    case "card_first":
      return "Finish the card first, then we'll go on.";
    case "not_now":
      return step ? `Not yet. Next: ${step.task[0].toLowerCase()}${step.task.slice(1)}.` : "You're done at the bench. Hand in when you're ready.";
    case "blank":
      return "Fill in every part, or press the button to be shown how.";
    case "not_a_number":
      return "I can't read one of those. Type just a number, like 0.0238.";
    default:
      return REPLIES[no];
  }
}

// ---------------------------------------------------------------- the results

export type Result = { step: string; label: string; unit: string; given: string; right: boolean; correct: string; help: string | null };
/** The problems that count: of a problem and the second one like it, whichever went better. */
export function counted(steps: readonly LabStep[], r: Run): LabStep[] {
  const right = (s: LabStep) => Object.values(r.answers[s.id] ?? {}).filter((a) => a.right).length;
  return steps
    .filter((s) => s.final && !s.again)
    .map((s) => {
      const two = steps.find((x) => x.again === s.id);
      return two && right(two) > right(s) ? two : s;
    });
}
/** The problems done alone: every box, right or not. */
export function results(steps: readonly LabStep[], r: Run): Result[] {
  return counted(steps, r)
    .flatMap((s) =>
      s.fields!(r.bench).map((f) => {
        const a = r.answers[s.id]?.[f.id];
        return { step: s.id, label: f.label, unit: f.kind === "number" ? f.unit : "", given: a?.given ?? "", right: a?.right ?? false, correct: f.right, help: a?.help ?? a?.note ?? null };
      }),
    );
}
/** Practice cards that took more than one try. */
export const stumbles = (steps: readonly LabStep[], r: Run) => steps.filter((s) => !s.final && Object.values(r.answers[s.id] ?? {}).some((a) => a.misses > 0 || a.shown));
