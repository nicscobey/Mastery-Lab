"use client";

import { SOLUTIONS, ionsOf, ionsText, mix, solubleReason, solutionOf, type SolutionId } from "@/lib/labs/ions/chem";
import { displaysOf, ionRules, onStage, type Need, type Refusal, type Stage, type StageAction } from "@/lib/labs/ions/stage";
import { BRIEFING, OPENING, PARTS, TITLE, makeSteps, mixFacts, type Card, type PartId } from "@/lib/labs/ions/steps";
import type { Bench } from "@/lib/labs/guided/engine";
import { GuidedLab, type KeepRun, type SavedRun } from "../guided/guided-lab";
import type { LabKit, Target, Word } from "../guided/kit";
import { Table, Words, seen } from "../guided/notebook";
import type { LabMode } from "../shell/start-card";
import type { PickItem } from "../shell/pick";
import { IonsButtons, hasButtons } from "./buttons";
import { Chart, Equations, IonsFigure, mixRows } from "./figures";
import { PLATE_AT, SWITCH_AT, bottleAt } from "./places";
import { IonsScene, bottlesOut, type IonsApi } from "./scene";

// The ionic equations lab (docs/labs/ionic-equations-lab.md): Unit 6's
// precipitates, from a dissolving crystal to a net ionic equation, on the
// shared guided page.

const WORDS: Word[] = [
  { after: "", word: "Ion", means: "an atom, or a group of atoms, with a charge." },
  { after: "", word: "Subscript", means: "the small number after a symbol in a formula. It counts what's just before it: CaCl₂ has 2 Cl." },
  { after: "salt", word: "Dissociate", means: "to come apart into ions in water." },
  { after: "salt", word: "Aqueous, (aq)", means: "dissolved in water. A solid is (s)." },
  { after: "calcium", word: "Coefficient", means: "the number in front of a formula or an ion. It counts how many there are: 2 Cl⁻." },
  { after: "carbonate", word: "Polyatomic ion", means: "a group of atoms, joined by covalent bonds, with one charge. It stays together in water: CO₃²⁻." },
  { after: "first-mix", word: "Precipitate", means: "a solid that forms when two solutions are mixed." },
  { after: "clear-mix", word: "No Rxn", means: "no reaction. Every ion stays dissolved." },
  { after: "swap-card", word: "Cation, anion", means: "a cation is a positive ion, and an anion is a negative ion." },
  { after: "swap-card", word: "Double replacement", means: "a reaction in which two compounds trade partners." },
  { after: "rules-card", word: "Soluble, insoluble", means: "soluble compounds dissolve in water. Insoluble ones don't, so they make a precipitate." },
  { after: "three-equations", word: "Molecular equation", means: "shows every compound as a whole formula." },
  { after: "three-equations", word: "Complete ionic equation", means: "shows every (aq) compound split into its ions. Solids stay together." },
  { after: "three-equations", word: "Spectator ion", means: "an ion that's the same on both sides. It's there, but it doesn't take part." },
  { after: "net-card", word: "Net ionic equation", means: "what's left once the spectators are crossed out: only what reacts." },
];
const EQUATIONS_AT: { after: string; pair: readonly [SolutionId, SolutionId] }[] = [
  { after: "net-card", pair: ["NaCl", "AgNO3"] },
  { after: "mg-net", pair: ["MgSO4", "NaOH"] },
  { after: "fe-net", pair: ["FeCl3", "NaOH"] },
];

function picksFor(api: IonsApi, act: (a: StageAction) => void): Record<string, PickItem> {
  const { stage } = api.bench;
  const items: Record<string, PickItem> = {};
  if (api.locked) return items;
  if (stage.kind === "crystal") items.switch = { label: stage.dissolved ? "Take the water away" : "Add water", activate: () => act({ type: "dissolve" }) };
  else for (const id of bottlesOut(api)) items[id] = { label: `Add two drops of ${SOLUTIONS[id].name}`, activate: () => act({ type: "drop", id }) };
  return items;
}
function targetsFor(api: IonsApi): Record<string, Target> {
  const bottles = bottlesOut(api);
  return {
    plate: { at: PLATE_AT.clone().setY(0.02), top: 0.05, ring: 0.09 },
    switch: { at: SWITCH_AT.clone().setY(0.04), top: 0.085, ring: 0.063 },
    ...Object.fromEntries(bottles.map((id) => [id, { at: bottleAt(bottles, id).setY(0.05), top: 0.13, ring: 0.034 }])),
  };
}
/** The bottle or switch to use next: which to mix with NaOH is the student's own choice. */
function next({ bench: { stage }, need }: IonsApi): string | null {
  if (need?.to === "dissolve") return "switch";
  if (need?.to === "mix" && stage.kind === "well") return need.pair.find((id) => stage.drops.length !== 1 || stage.drops[0] !== id) ?? null;
  return null;
}
const list = (xs: string[]) => xs.join(". ");

function freeFacts(stage: Stage): { title: string; lines: string[]; card?: Card } {
  if (stage.kind === "crystal") {
    const c = solutionOf(stage.id);
    return { title: `${c.formula}, ${c.name}`, lines: [solubleReason(c), `${c.formula}(s) → ${ionsText(ionsOf(c))}`], card: { show: "split", of: stage.id } };
  }
  if (stage.drops.length < 2) return { title: "The spot plate", lines: [stage.drops.length ? "Now add a different solution to the same well." : "Add two solutions to a well. Will they make a precipitate?"], card: { show: "rules" } };
  const m = mix(stage.drops[0], stage.drops[1]);
  return { title: `${m.a.formula} + ${m.b.formula}`, lines: mixFacts(m), card: m.solid ? { show: "equations", pair: [stage.drops[0], stage.drops[1]], upTo: "complete", cross: true } : null };
}

const EMPTY = "Each mix you test is written down here.";
const done = (b: Bench<Stage>) => seen(b, EQUATIONS_AT);
const KIT: LabKit<Stage, StageAction, Refusal, Need, Card, PartId> = {
  title: TITLE,
  freeHint: "Any two solutions, any crystal",
  freeTip: "Choose what to mix below",
  briefing: BRIEFING,
  opening: OPENING,
  parts: PARTS,
  makeSteps,
  rules: ionRules,
  freeStart: onStage.well(),
  viewerName: "the magnified drop",
  controls: [
    ["Click a bottle", "Add two drops to the well"],
    ["Click the switch", "Put the crystal in water"],
    ["Click the window", "See the ions close up"],
  ],
  picks: picksFor,
  targets: targetsFor,
  next,
  Scene: IonsScene,
  Buttons: IonsButtons,
  hasButtons,
  Figure: IonsFigure,
  freeFacts,
  describe: (stage, off) => `Magnified view of a drop. ${list(displaysOf(stage, off).map((d) => `${d.title}: ${d.value ?? "off"}`))}.`,
  notebook: {
    tabs: [
      { id: "results", name: "Results", page: (b) => <Table of={mixRows(b)} empty={EMPTY} testId="results-table" /> },
      {
        id: "equations",
        name: "Equations",
        page: (b) =>
          done(b).length ? (
            done(b).map(({ pair }) => (
              <div key={pair.join()} className="border-b border-slate-200 pb-3 last:border-0">
                <Equations m={mix(...pair)} upTo="net" cross />
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-600">Each equation you finish is written down here, in all three forms.</p>
          ),
      },
      { id: "rules", name: "Solubility", page: () => <Chart /> },
      { id: "words", name: "Words", page: (b) => <Words bench={b} words={WORDS} /> },
    ],
    first: (b) => (done(b).length ? "equations" : "results"),
    count: (b) => b.tried.length + done(b).length,
    latest: (b) => ({ title: "What you mixed", table: mixRows(b), empty: EMPTY }),
  },
};

export type IonsRun = SavedRun<Stage>;
export default function IonicEquationsLab(props: { onlyMode?: LabMode | null; keep?: KeepRun<Stage> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  return <GuidedLab kit={KIT} {...props} />;
}
