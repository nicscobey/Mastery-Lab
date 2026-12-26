"use client";

import { leftCount, masses, pretty, speciesOf } from "@/lib/labs/balancing/chem";
import { balanceRules, canChange, displaysOf, nameOf, onStage, type Need, type Refusal, type Stage, type StageAction } from "@/lib/labs/balancing/stage";
import { BRIEFING, OPENING, PARTS, TITLE, freeFacts, makeSteps, type Card, type PartId } from "@/lib/labs/balancing/steps";
import { GuidedLab, type KeepRun, type SavedRun } from "../guided/guided-lab";
import type { LabKit, Target, Word } from "../guided/kit";
import { Words } from "../guided/notebook";
import type { PickItem } from "../shell/pick";
import type { LabMode } from "../shell/start-card";
import { BalanceButtons, hasButtons } from "./buttons";
import { BalanceFigure, Finished, FourSteps, balancedIn, screenRows } from "./figures";
import { BalanceScene, nextThing, padsOut, type BalanceApi } from "./scene";

// The balancing equations lab (docs/labs/balancing-lab.md): build an equation
// out of atoms, run it, and fix the ones where atoms have nowhere to go, on
// the shared guided page.

const WORDS: Word[] = [
  { after: "", word: "Reactants", means: "what you start with, on the left of the arrow." },
  { after: "", word: "Products", means: "what's made, on the right of the arrow." },
  { after: "magnesium-run", word: "Law of Conservation of Matter", means: "matter can't be created or destroyed. Every atom that goes in comes out." },
  { after: "magnesium-fix", word: "Balanced", means: "the same number of each kind of atom on both sides." },
  { after: "magnesium-fix", word: "Coefficient", means: "the number in front of a formula: the 2 in 2 MgO. It says how many of that particle. A 1 isn't written." },
  { after: "magnesium-fix", word: "Subscript", means: "the small number in a formula: the ₂ in O₂. It says how many of that atom are in one particle. Never change it to balance." },
  { after: "silver", word: "Polyatomic ion", means: "a group of atoms that acts as one piece, like NO₃ or SO₄. If it's the same on both sides, count it as one thing." },
];
const EMPTY = "Each equation you balance is written down here.";

function picksFor(api: BalanceApi, act: (a: StageAction) => void): Record<string, PickItem> {
  const items: Record<string, PickItem> = {};
  if (api.locked) return items;
  const { need } = api;
  speciesOf(api.bench.stage.eq).forEach((s, i) => {
    if (need?.to !== "run" && need?.to !== "subscript" && canChange(need, i)) items[`s${i}`] = { label: `Add one more ${pretty(s.formula)}`, activate: () => act({ type: "more", i }) };
  });
  if (need?.to !== "subscript" && need?.to !== "match") items.switch = { label: "React: run it and see where the atoms go", activate: () => act({ type: "run" }) };
  return items;
}
const targetsFor = (api: BalanceApi): Record<string, Target> => Object.fromEntries(padsOut(api).map(({ id, at }) => [id, { at: at.clone().setY(0.05), top: 0.15 }]));

const KIT: LabKit<Stage, StageAction, Refusal, Need, Card, PartId> = {
  title: TITLE,
  freeHint: "Any of 38 equations, to balance your way",
  freeTip: "Drag a model into the light, or one out of it · drag the table to turn it",
  briefing: BRIEFING,
  opening: OPENING,
  parts: PARTS,
  makeSteps,
  rules: balanceRules,
  freeStart: onStage("propane"),
  viewerName: "the atoms",
  hologram: { displays: (stage, off) => displaysOf(stage, off, masses(stage.eq, stage.n)) },
  controls: [
    ["Drag a model into the light, or click it", "Add one more of it"],
    ["Drag one out of the light", "Take it away"],
    ["Click the scale", "React: run the reaction"],
    ["Click the table", "See the atoms close up"],
  ],
  picks: picksFor,
  targets: targetsFor,
  next: nextThing,
  Scene: BalanceScene,
  Buttons: BalanceButtons,
  hasButtons,
  placesAlso: true,
  Figure: BalanceFigure,
  freeCardHidden: true,
  freeFacts: (stage) => ({ title: nameOf(stage.eq), lines: freeFacts(stage), card: { show: "counts" } }),
  describe: (stage, off) =>
    `The equation now: ${speciesOf(stage.eq)
      .map((s, i) => `${i === leftCount(stage.eq) ? "makes " : ""}${stage.n[i]} ${s.name}`)
      .join(", ")}. ${displaysOf(stage, off, masses(stage.eq, stage.n))
      .map((d) => `${d.title}: ${d.value ?? "off"}`)
      .join(". ")}.`,
  notebook: {
    tabs: [
      { id: "equations", name: "Equations", page: (b) => (balancedIn(b).length ? balancedIn(b).map((id) => <Finished key={id} id={id} />) : <p className="text-sm text-slate-600">{EMPTY}</p>) },
      { id: "steps", name: "The four steps", page: () => <FourSteps /> },
      { id: "words", name: "Words", page: (b) => <Words bench={b} words={WORDS} /> },
    ],
    first: (b) => (b.done.includes("propane-c") ? "steps" : "equations"),
    count: (b) => balancedIn(b).length,
    latest: (b) => ({ title: "What you balanced", table: screenRows(b), empty: EMPTY }),
  },
};

export type BalancingRun = SavedRun<Stage>;
export default function BalancingLab(props: { onlyMode?: LabMode | null; keep?: KeepRun<Stage> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  return <GuidedLab kit={KIT} {...props} />;
}
