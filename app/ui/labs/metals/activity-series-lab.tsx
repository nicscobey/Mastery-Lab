"use client";

import { alone, forHalogens, solutionOf, type ElementId, type SolutionId } from "@/lib/labs/metals/chem";
import { displaysOf, metalRules, onStage, type Need, type Refusal, type Stage, type StageAction } from "@/lib/labs/metals/stage";
import { BRIEFING, OPENING, PARTS, TITLE, dipFacts, makeSteps, type Card, type PartId } from "@/lib/labs/metals/steps";
import type { Bench } from "@/lib/labs/guided/engine";
import { GuidedLab, type KeepRun, type SavedRun } from "../guided/guided-lab";
import type { LabKit, Word } from "../guided/kit";
import { Table, Words, seen } from "../guided/notebook";
import type { LabMode } from "../shell/start-card";
import { MetalsButtons, hasButtons } from "./buttons";
import { Finished, MetalsFigure, Series, screenRows, testRows } from "./figures";
import { picksFor, targetsFor } from "./reach";
import { MetalsScene, nextThing } from "./scene";

// The activity series lab (docs/labs/activity-series-lab.md): Unit 6's single
// replacement, from a zinc strip in copper sulfate to a balanced equation, on
// the shared guided page.

const WORDS: Word[] = [
  { after: "", word: "Ion", means: "an atom, or a group of atoms, with a charge." },
  { after: "zinc-copper", word: "Electron, e⁻", means: "a tiny particle with a 1− charge. An atom that loses electrons becomes a positive ion." },
  { after: "zinc-copper", word: "Single replacement", means: "a reaction in which one element replaces another in a compound." },
  { after: "copper-zinc", word: "No Rxn", means: "no reaction." },
  { after: "copper-zinc", word: "Reactive", means: "reacts easily. A more reactive metal takes the place of a less reactive one." },
  { after: "rank-card", word: "Activity series", means: "a list of elements from most reactive to least reactive. An element replaces any element below it." },
  { after: "products-card", word: "Subscript", means: "the small number in a formula. It makes the charges add up to zero: Mg(NO₃)₂." },
  { after: "silver-numbers", word: "Coefficient", means: "the number in front of a formula: 2 AgNO₃. It counts everything in the formula. Changing it balances an equation." },
  { after: "acid-dip", word: "Diatomic element", means: "an element whose atoms go in pairs when it's by itself: H₂, N₂, O₂, F₂, Cl₂, Br₂, I₂." },
  { after: "chlorine-dip", word: "Halogen", means: "an element in the periodic table's second-to-last column: F, Cl, Br, I, At. Its ion is 1−." },
];
const EQUATIONS_AT: { after: string; pair: readonly [ElementId, SolutionId] }[] = [
  { after: "products-card", pair: ["Zn", "CuSO4"] },
  { after: "silver-numbers", pair: ["Mg", "AgNO3"] },
  { after: "nickel-numbers", pair: ["Al", "NiNO32"] },
  { after: "acid-card", pair: ["Mg", "HCl"] },
  { after: "chlorine-dip", pair: ["Cl", "KBr"] },
  { after: "halogen-card", pair: ["Br", "NaI"] },
];

const EMPTY = "Each test you do is written down here.";
const done = (b: Bench<Stage>) => seen(b, EQUATIONS_AT);
const KIT: LabKit<Stage, StageAction, Refusal, Need, Card, PartId> = {
  title: TITLE,
  freeHint: "Any metal, any solution",
  freeTip: "Drag a metal into the light, or choose below · drag the table to turn it",
  briefing: BRIEFING,
  opening: OPENING,
  parts: PARTS,
  makeSteps,
  rules: metalRules,
  freeStart: onStage("CuSO4"),
  viewerName: "the magnified metal",
  hologram: { displays: displaysOf },
  controls: [
    ["Drag a metal strip into the light, or click it", "Put it in the beaker"],
    ["Drag a beaker into the light, or click it", "Switch to that solution"],
    ["Click the table", "See the atoms close up"],
  ],
  picks: picksFor,
  targets: targetsFor,
  next: nextThing,
  Scene: MetalsScene,
  Buttons: MetalsButtons,
  placesAlso: true,
  freeCardHidden: true,
  hasButtons,
  Figure: MetalsFigure,
  freeFacts: (stage) => ({
    title: `${stage.element ? `${alone(stage.element)} + ` : ""}${solutionOf(stage.solution).formula}`,
    lines: dipFacts(stage),
    card: { show: "series", halogens: forHalogens(stage.solution), mark: stage.element ? [stage.element] : [] },
  }),
  describe: (stage, off) =>
    `Magnified view of the beaker. ${displaysOf(stage, off)
      .map((d) => `${d.title}: ${d.value ?? "off"}`)
      .join(". ")}.`,
  notebook: {
    tabs: [
      { id: "results", name: "Results", page: (b) => <Table of={testRows(b)} empty={EMPTY} testId="results-table" /> },
      { id: "equations", name: "Equations", page: (b) => (done(b).length ? done(b).map(({ pair }) => <Finished key={pair.join()} pair={pair} />) : <p className="text-sm text-slate-600">Each equation you finish is written down here.</p>) },
      { id: "series", name: "Series", page: (b) => (b.done.includes("rank-card") ? <Series /> : <p className="text-sm text-slate-600">You&apos;ll make an activity series soon. Then the whole class&apos;s list goes here.</p>) },
      { id: "words", name: "Words", page: (b) => <Words bench={b} words={WORDS} /> },
    ],
    first: (b) => (b.done.includes("rank-card") ? "series" : "results"),
    count: (b) => b.tried.length + done(b).length,
    latest: (b) => ({ title: "What you tested", table: screenRows(b), empty: EMPTY }),
  },
};

export type MetalsRun = SavedRun<Stage>;
export default function ActivitySeriesLab(props: { onlyMode?: LabMode | null; keep?: KeepRun<Stage> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  return <GuidedLab kit={KIT} {...props} />;
}
