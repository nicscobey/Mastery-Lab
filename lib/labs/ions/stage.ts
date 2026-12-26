import { SOLUTIONS, isSlight, mix, pairKey, solutionOf, type SolutionId } from "./chem";
import type { Rules } from "../guided/engine";

// What's on the bench: a crystal in water, or a well on the spot plate with
// up to two solutions in it. The hologram table shows it magnified, down to the ions.

export type Stage =
  | { kind: "crystal"; id: SolutionId; dissolved: boolean }
  /** `lit`: the spectator ions are pointed out. */
  | { kind: "well"; drops: readonly SolutionId[]; lit: boolean };

export const onStage = {
  crystal: (id: SolutionId, dissolved = false): Stage => ({ kind: "crystal", id, dissolved }),
  well: (...drops: SolutionId[]): Stage => ({ kind: "well", drops, lit: false }),
  lit: (a: SolutionId, b: SolutionId): Stage => ({ kind: "well", drops: [a, b], lit: true }),
};

export type Need =
  | { to: "dissolve" }
  | { to: "mix"; pair: readonly [SolutionId, SolutionId] }
  /** One solution with each of the others. */
  | { to: "mix-each"; one: SolutionId; others: readonly SolutionId[] };

export type StageAction =
  | { type: "dissolve" }
  /** Two drops into the well. A third solution starts a clean one. */
  | { type: "drop"; id: SolutionId }
  /** Free play: put something else on the bench. */
  | { type: "show"; stage: Stage };
export type Refusal = "no_crystal" | "no_well" | "same" | "not_that_one" | "needs_the_one" | "tried_that";

export const bottlesFor = (need: Need): readonly SolutionId[] => (need.to === "mix" ? need.pair : need.to === "mix-each" ? [need.one, ...need.others] : []);

export const ionRules: Rules<Stage, StageAction, Refusal, Need> = {
  start: onStage.crystal("NaCl"),
  act(stage, a, need, tried) {
    switch (a.type) {
      case "show":
        return { stage: a.stage };
      case "dissolve":
        if (stage.kind !== "crystal") return { refused: "no_crystal" };
        return { stage: { ...stage, dissolved: need ? true : !stage.dissolved } };
      case "drop": {
        if (stage.kind !== "well") return { refused: "no_well" };
        const first = stage.drops.length === 1 ? stage.drops[0] : null;
        if (first === a.id) return { refused: "same" };
        if (need && !bottlesFor(need).includes(a.id)) return { refused: "not_that_one" };
        if (need?.to === "mix-each" && first && first !== need.one && a.id !== need.one) return { refused: "needs_the_one" };
        if (need?.to === "mix-each" && first && tried.includes(pairKey(first, a.id))) return { refused: "tried_that" };
        return first ? { stage: onStage.well(first, a.id), tried: pairKey(first, a.id) } : { stage: onStage.well(a.id) };
      }
    }
  },
  reached(need, stage, tried) {
    if (need.to === "dissolve") return stage.kind === "crystal" && stage.dissolved;
    if (need.to === "mix") return stage.kind === "well" && stage.drops.length === 2 && pairKey(stage.drops[0], stage.drops[1]) === pairKey(...need.pair);
    return need.others.every((o) => tried.includes(pairKey(need.one, o)));
  },
  refusalText(no, a) {
    const name = "id" in a ? solutionOf(a.id).formula : "";
    switch (no) {
      case "same":
        return `There's already ${name} in this well. Add a different solution to it.`;
      case "not_that_one":
        return `${name} isn't part of this one. The task at the top left says which to mix.`;
      case "needs_the_one":
        return "Every well needs NaOH this time. Add NaOH to this one.";
      case "tried_that":
        return `You've tested ${name} already. It's in your data table. Pick one that isn't there yet.`;
      case "no_crystal":
      case "no_well":
        return "There's nothing to use that on just now.";
    }
  },
};

export type Shown = { title: string; value: string | null };
/** What each display over the hologram says. A null value: it's switched off, because it's the question. */
export function displaysOf(stage: Stage, off: readonly string[]): [Shown, Shown, Shown] {
  const unless = (d: string, value: string) => (off.includes(d) ? null : value);
  if (stage.kind === "crystal") {
    const c = SOLUTIONS[stage.id];
    return [
      { title: "In the light", value: `${c.formula}${stage.dissolved ? "(aq)" : "(s)"}` },
      { title: "What it is", value: stage.dissolved ? "ions, drifting apart" : "a solid crystal" },
      { title: "In water?", value: stage.dissolved ? "yes" : "not yet" },
    ];
  }
  if (stage.drops.length < 2) {
    const c = stage.drops[0] && SOLUTIONS[stage.drops[0]];
    return [
      { title: "In the well", value: c ? c.formula : "empty" },
      { title: "What you see", value: c ? "one solution" : "a clean well" },
      { title: "Solid", value: "none" },
    ];
  }
  const m = mix(stage.drops[0], stage.drops[1]);
  const slight = m.products.some(isSlight);
  return [
    { title: "In the well", value: `${m.a.formula} + ${m.b.formula}` },
    { title: "What you see", value: unless("see", m.solid ? "it turned cloudy" : slight ? "clear, or barely cloudy" : "no change") },
    { title: "Solid", value: unless("solid", m.solid ? m.solid.formula : "none") },
  ];
}
