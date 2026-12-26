import type { Rules } from "../guided/engine";
import { EQUATIONS, MOST, common, equationOf, isBalanced, isSolved, leftCount, ones, order, piecesOf, pieceText, pretty, solve, some, speciesOf, tally, type EqId, type PieceId } from "./chem";

// What's on the bench: one equation, how many of each particle the student
// has put in the plan, and whether the reaction has been run to test it.

export type Stage = {
  eq: EqId;
  /** The coefficients, left to right. */
  n: readonly number[];
  /** The plan has been tested: the atoms have gone where they can. */
  ran: boolean;
  /** How much "Show me how" has said about these numbers. */
  hint: 0 | 1 | 2;
};
export const onStage = (eq: EqId, n: readonly number[] = ones(eq), ran = false): Stage => ({ eq, n, ran, hint: 0 });

export type Need =
  | { to: "run" }
  | { to: "subscript" }
  /** One piece's counts match. `only`: the substances whose number can change. */
  | { to: "match"; piece: PieceId; only: readonly number[] }
  /** Balanced in smallest whole numbers, and tested. */
  | { to: "solve"; only?: readonly number[]; double?: boolean };
export type StageAction = { type: "more"; i: number } | { type: "less"; i: number } | { type: "run" } | { type: "subscript" } | { type: "double" } | { type: "hint" } | { type: "choose"; eq: EqId } | { type: "show"; stage: Stage };
export type Refusal = "last_one" | "too_many" | "leave_it" | "run_only" | "subscript_only" | "no_room";

export const canChange = (need: Need | null, i: number) => !need || (need.to === "solve" || need.to === "match" ? !need.only || need.only.includes(i) : false);
export const canDouble = (need: Need | null) => !need || (need.to === "solve" && !!need.double);

export const balanceRules: Rules<Stage, StageAction, Refusal, Need> = {
  start: onStage("magnesium"),
  act(stage, a, need) {
    const set = (n: readonly number[]) => ({ stage: { ...stage, n, ran: false, hint: 0 as const } });
    switch (a.type) {
      case "show":
        return { stage: a.stage };
      case "choose":
        return { stage: onStage(a.eq) };
      case "hint":
        return { stage: { ...stage, hint: stage.hint === 0 ? 1 : 2 } };
      case "subscript":
        if (need && need.to !== "subscript") return { refused: "leave_it" };
        return { stage: onStage("peroxide", ones("peroxide"), true) };
      case "run": {
        if (need?.to === "subscript") return { refused: "subscript_only" };
        const next = { ...stage, ran: true, hint: 0 as const };
        return isSolved(stage.eq, stage.n) ? { stage: next, tried: stage.eq } : { stage: next };
      }
      case "double":
        if (!canDouble(need)) return { refused: "leave_it" };
        return stage.n.some((k) => k * 2 > MOST) ? { refused: "no_room" } : set(stage.n.map((k) => k * 2));
      case "more":
      case "less": {
        if (need?.to === "run") return { refused: "run_only" };
        if (need?.to === "subscript") return { refused: "subscript_only" };
        if (!canChange(need, a.i)) return { refused: "leave_it" };
        const k = stage.n[a.i] + (a.type === "more" ? 1 : -1);
        if (k < 1) return { refused: "last_one" };
        if (k > MOST) return { refused: "too_many" };
        return set(stage.n.map((was, i) => (i === a.i ? k : was)));
      }
    }
  },
  reached(need, stage) {
    switch (need.to) {
      case "run":
        return stage.ran;
      case "subscript":
        return stage.eq === "peroxide";
      case "match": {
        const t = tally(stage.eq, stage.n).find((x) => x.piece === need.piece)!;
        return t.left === t.right;
      }
      case "solve":
        return stage.ran && isSolved(stage.eq, stage.n);
    }
  },
  refusalText(no) {
    switch (no) {
      case "last_one":
        return "There has to be at least one. Without it, it would be a different reaction.";
      case "too_many":
        return `${MOST} is all the window has room for. The smallest whole numbers are lower than that.`;
      case "no_room":
        return "Doubling that wouldn't fit in the window. Take some away first.";
      case "leave_it":
        return "Leave that one alone for now. The task at the top left says which number to change.";
      case "run_only":
        return "First see what happens with one of each. Press React.";
      case "subscript_only":
        return "First try the shortcut. Press “Write H₂O₂ instead”.";
    }
  },
};

export type Shown = { title: string; value: string | null };
const amu = (m: number) => `${m.toFixed(1)} amu`;
/** What the displays under the window say. */
export function displaysOf(stage: Stage, off: readonly string[], masses: readonly [number, number]): [Shown, Shown, Shown] {
  const hide = off.includes("counts") && !stage.ran;
  const done = isBalanced(stage.eq, stage.n);
  return [
    { title: "Mass going in", value: hide ? null : amu(masses[0]) },
    { title: "Do the atoms match?", value: hide ? null : !done ? "not yet" : common(stage.n) > 1 ? "yes, but not smallest" : "yes" },
    { title: "Mass coming out", value: hide ? null : amu(masses[1]) },
  ];
}

const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** After React: what happened to the atoms. */
export function resultText({ eq, n }: Stage): string {
  const rows = tally(eq, n);
  const extra = rows.filter((t) => t.left > t.right).map((t) => some(t.left - t.right, t.piece));
  const empty = rows.filter((t) => t.right > t.left).map((t) => some(t.right - t.left, t.piece));
  if (!extra.length && !empty.length) return common(n) > 1 ? `Every atom has a place. But every number can be divided by ${common(n)}, so these aren't the smallest whole numbers.` : "Every atom has a place, and no outline is empty. It's balanced!";
  const one = (xs: string[], single: string, many: string) => (xs.length === 1 && xs[0].startsWith("1 ") ? single : many);
  return [extra.length ? `${list(extra)} ${one(extra, "has", "have")} nowhere to go.` : "", empty.length ? `The products still need ${list(empty)}.` : ""].filter(Boolean).join(" ");
}

/** "Show me how", for whatever numbers are there now: first where to look, then what to do. */
export function hintText({ eq, n, hint }: Stage): string | null {
  if (!hint) return null;
  if (isBalanced(eq, n)) return common(n) > 1 ? `Everything matches, but all the numbers can be divided by ${common(n)}. Do that, then press React.` : "Everything matches. Press React to test it.";
  const rows = tally(eq, n);
  const goal = solve(eq);
  const piece = order(eq).find((p) => rows.some((t) => t.piece === p && t.left !== t.right))!;
  const { left, right } = rows.find((t) => t.piece === piece)!;
  const look = `Look at ${pieceText(piece)}: ${left} on the left, ${right} on the right.`;
  const has = speciesOf(eq).flatMap((s, i) => (piecesOf(s.formula).includes(piece) && n[i] !== goal[i] ? [i] : []));
  // The side that's short first: adding is what a student would try.
  const short = has.filter((i) => i < leftCount(eq) === left < right && n[i] < goal[i]);
  const i = short[0] ?? has[0];
  if (hint === 1) return `${look} The ${left < right ? "left" : "right"} needs more.`;
  return `${look} Make it ${goal[i]} ${pretty(speciesOf(eq)[i].formula)}${goal[i] === 1 ? " (a 1 isn't written)" : ""}.`;
}

export const nameOf = (eq: EqId) => equationOf(eq).name;
export const FREE: readonly EqId[] = (Object.keys(EQUATIONS) as EqId[]).filter((id) => id !== "peroxide");
