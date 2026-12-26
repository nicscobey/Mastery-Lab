"use client";

import { alone, pairOf, react, solutionOf } from "@/lib/labs/metals/chem";
import { metalRules, onStage, type Need, type Refusal, type Stage, type StageAction } from "@/lib/labs/metals/stage";
import { redoxOf, type Pair } from "@/lib/labs/redox/chem";
import { BRIEFING, OPENING, PARTS, TITLE, displaysOf, makeSteps, redoxFacts, type Card, type PartId } from "@/lib/labs/redox/steps";
import type { Bench } from "@/lib/labs/guided/engine";
import { GuidedLab, type KeepRun, type SavedRun } from "../guided/guided-lab";
import type { LabKit, Rows, Word } from "../guided/kit";
import { Table, Words, seen } from "../guided/notebook";
import { MetalsButtons, hasButtons } from "../metals/buttons";
import { picksFor, targetsFor } from "../metals/reach";
import { MetalsScene, nextThing, type MetalsApi } from "../metals/scene";
import type { LabMode } from "../shell/start-card";
import { FinishedHalves, RedoxFigure, Rules } from "./figures";

// The redox lab (docs/labs/redox-lab.md): Unit 8's redox, from who loses
// electrons to an equation balanced with them, on the activity series lab's
// bench and the shared guided page.

const WORDS: Word[] = [
  { after: "", word: "Electron, e⁻", means: "a tiny particle with a 1− charge." },
  { after: "", word: "Ion", means: "an atom, or a group of atoms, with a charge." },
  { after: "zinc-copper", word: "Oxidation", means: "losing electrons. The oxidation state goes up. (LEO)" },
  { after: "zinc-copper", word: "Reduction", means: "gaining electrons. The oxidation state goes down. (GER)" },
  { after: "zinc-copper", word: "Redox reaction", means: "a reaction in which electrons go from one element to another." },
  { after: "rules-card", word: "Oxidation state", means: "a number that says how many electrons an atom has lost (+) or gained (−)." },
  { after: "agent-card", word: "Reducing agent", means: "gives electrons away, so the other one is reduced. It's oxidized itself." },
  { after: "agent-card", word: "Oxidizing agent", means: "takes electrons, so the other one is oxidized. It's reduced itself." },
  { after: "halves-card", word: "Half-reaction", means: "only the oxidation or only the reduction, with its electrons written in." },
  { after: "nickel-join", word: "Spectator ion", means: "an ion that's there but doesn't take part. It's the same on both sides." },
];
const HALVES_AT: { after: string; pair: Pair; whole: boolean }[] = [
  { after: "halves-card", pair: ["Zn", "CuSO4"], whole: false },
  { after: "halves-card", pair: ["Mg", "SnCl2"], whole: false },
  { after: "silver-join", pair: ["Mg", "AgNO3"], whole: true },
  { after: "nickel-join", pair: ["Al", "NiNO32"], whole: true },
];
const METHOD: { after: string; title: string; steps: string[] }[] = [
  { after: "states-card", title: "Which is oxidized, and which is reduced?", steps: ["Find any ion that's the same on both sides. It didn't change.", "Write the oxidation state of everything else, on both sides.", "Compare before and after.", "Up is oxidized. Down is reduced."] },
  { after: "nickel-join", title: "Balancing with electrons", steps: ["Decide what's oxidized and what's reduced.", "Write both half-reactions, with the atoms balanced.", "Add the electrons: product side for oxidation, reactant side for reduction.", "Multiply until electrons lost equal electrons gained.", "Add the two. The electrons cancel.", "Check the atoms, and the total charge on each side."] },
];

const EMPTY = "Each reaction you do is written down here.";
/** Written down once its own questions are over. */
const ASKED: Record<string, string> = { "Zn+CuSO4": "trade-card", "Zn+HCl": "acid-card", "Ni+AgNO3": "fate-card", "Cl+KBr": "agent-card" };
const known = (b: Bench<Stage>) => b.tried.filter((key) => !ASKED[key] || b.done.includes(ASKED[key]) || !b.done.length);
const rowsOf = (b: Bench<Stage>): Rows => ({
  head: ["Reaction", "Oxidized", "Reduced"],
  rows: known(b)
    .map(pairOf)
    .map(([e, s]) => {
      const x = react(e, s).reacts && react(e, s).other !== e ? redoxOf([e, s]) : null;
      return [`${alone(e)} + ${solutionOf(s).formula}`, x ? `${x.ox.from} → ${x.ox.to}` : "No Rxn", x ? `${x.red.from} → ${x.red.to}` : "No Rxn"];
    }),
});

const Scene = (props: { api: MetalsApi; act: (a: StageAction) => boolean; on: boolean }) => <MetalsScene {...props} shown={displaysOf(props.api.bench.stage, props.api.off)} />;
const halves = (b: Bench<Stage>) => seen(b, HALVES_AT);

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
  Scene,
  Buttons: MetalsButtons,
  placesAlso: true,
  freeCardHidden: true,
  hasButtons,
  Figure: RedoxFigure,
  freeFacts: (stage) => {
    const r = stage.element ? react(stage.element, stage.solution) : null;
    return {
      title: `${r ? `${alone(r.element)} + ` : ""}${solutionOf(stage.solution).formula}`,
      lines: redoxFacts(stage),
      card: r?.reacts && r.other !== r.element ? { show: "join", pair: [r.element, stage.solution] } : null,
    };
  },
  describe: (stage, off) =>
    `Magnified view of the beaker. ${displaysOf(stage, off)
      .map((d) => `${d.title}: ${d.value ?? "off"}`)
      .join(". ")}.`,
  notebook: {
    tabs: [
      { id: "results", name: "Results", page: (b) => <Table of={rowsOf(b)} empty={EMPTY} testId="results-table" /> },
      { id: "halves", name: "Halves", page: (b) => (halves(b).length ? halves(b).map((h) => <FinishedHalves key={h.pair.join()} pair={h.pair} whole={h.whole} />) : <p className="text-sm text-slate-600">Each half-reaction you finish is written down here.</p>) },
      { id: "rules", name: "Rules", page: (b) => <RulesPage b={b} /> },
      { id: "words", name: "Words", page: (b) => <Words bench={b} words={WORDS} /> },
    ],
    first: (b) => (b.done.includes("rules-card") ? "rules" : "results"),
    count: (b) => known(b).length + halves(b).length,
    latest: (b) => ({ title: "Who lost, who gained", table: rowsOf(b), empty: EMPTY }),
  },
};

function RulesPage({ b }: { b: Bench<Stage> }) {
  if (!b.done.includes("rules-card")) return <p className="text-sm text-slate-600">The rules for oxidation states go here once you&apos;ve used them.</p>;
  return (
    <>
      <div>
        <p className="text-sm font-semibold text-slate-900">Oxidation states</p>
        <Rules />
      </div>
      {seen(b, METHOD).map((m) => (
        <div key={m.title}>
          <p className="text-sm font-semibold text-slate-900">{m.title}</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-slate-700">
            {m.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      ))}
    </>
  );
}

export type RedoxRun = SavedRun<Stage>;
export default function RedoxLab(props: { onlyMode?: LabMode | null; keep?: KeepRun<Stage> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  return <GuidedLab kit={KIT} {...props} />;
}
