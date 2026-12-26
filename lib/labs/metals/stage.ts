import type { Rules } from "../guided/engine";
import { alone, elementOf, forHalogens, lookOf, pairKey, react, solutionOf, type ElementId, type SolutionId } from "./chem";

// What's on the bench: one beaker of a solution, and what's been put in it
// (a strip of metal, or some of a halogen). The hologram table shows
// the metal's surface magnified, down to the atoms.

export type Stage = { solution: SolutionId; element: ElementId | null };
export const onStage = (solution: SolutionId, element: ElementId | null = null): Stage => ({ solution, element });

export type Need =
  | { to: "dip"; element: ElementId; solution: SolutionId }
  /** Every one of the metals in every one of the solutions. */
  | { to: "grid"; elements: readonly ElementId[]; solutions: readonly SolutionId[] };
export type StageAction =
  | { type: "dip"; id: ElementId }
  /** A fresh beaker. */
  | { type: "beaker"; id: SolutionId }
  | { type: "show"; stage: Stage };
export type Refusal = "not_that_one" | "tried_that" | "wrong_kind";

export const elementsFor = (need: Need): readonly ElementId[] => (need.to === "dip" ? [need.element] : need.elements);
export const solutionsFor = (need: Need): readonly SolutionId[] => (need.to === "dip" ? [need.solution] : need.solutions);

export const metalRules: Rules<Stage, StageAction, Refusal, Need> = {
  start: onStage("CuSO4"),
  act(stage, a, need, tried) {
    switch (a.type) {
      case "show":
        return { stage: a.stage };
      case "beaker":
        if (need && !solutionsFor(need).includes(a.id)) return { refused: "not_that_one" };
        return { stage: onStage(a.id) };
      case "dip": {
        if (need && !elementsFor(need).includes(a.id)) return { refused: "not_that_one" };
        if ((elementOf(a.id).kind === "halogen") !== forHalogens(stage.solution)) return { refused: "wrong_kind" };
        const key = pairKey(a.id, stage.solution);
        if (need?.to === "grid" && tried.includes(key)) return { refused: "tried_that" };
        return { stage: onStage(stage.solution, a.id), tried: key };
      }
    }
  },
  reached(need, stage, tried) {
    if (need.to === "dip") return stage.element === need.element && stage.solution === need.solution;
    return need.elements.every((e) => need.solutions.every((s) => tried.includes(pairKey(e, s))));
  },
  refusalText(no, a) {
    const name = a.type === "dip" ? alone(a.id) : a.type === "beaker" ? solutionOf(a.id).formula : "";
    switch (no) {
      case "not_that_one":
        return `${name} isn't part of this one. The task at the top left says which to use.`;
      case "tried_that":
        return `You've tested ${name} in this beaker already. It's in your table. Try another metal, or switch beakers.`;
      case "wrong_kind":
        return `${name} doesn't go in this beaker. Metals go in the first kind of solution, and halogens in the second.`;
    }
  },
};

export type Shown = { title: string; value: string | null };
/** What each display over the hologram says. A null value: it's switched off, because it's the question. */
export function displaysOf(stage: Stage, off: readonly string[]): [Shown, Shown, Shown] {
  const s = solutionOf(stage.solution);
  if (!stage.element)
    return [
      { title: "In the beaker", value: s.formula },
      { title: "What you see", value: "just the solution" },
      { title: "Set free", value: "nothing yet" },
    ];
  const r = react(stage.element, stage.solution);
  const unless = (d: string, value: string) => (off.includes(d) ? null : value);
  return [
    { title: "In the beaker", value: `${alone(r.element)} + ${s.formula}` },
    { title: "What you see", value: unless("see", lookOf(r)) },
    { title: "Set free", value: unless("made", r.reacts ? alone(r.other) : "nothing") },
  ];
}
