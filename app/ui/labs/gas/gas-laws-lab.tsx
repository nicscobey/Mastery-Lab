"use client";

import { free, gasRules, valuesOf, type Need, type Refusal, type Stage, type StageAction, type ToolId } from "@/lib/labs/gas/gas";
import { BRIEFING, OPENING, PARTS, TITLE, gasFacts, makeSteps, type Card, type PartId } from "@/lib/labs/gas/steps";
import type { Bench } from "@/lib/labs/guided/engine";
import { GuidedLab, type KeepRun, type SavedRun } from "../guided/guided-lab";
import type { LabKit, Target, Word } from "../guided/kit";
import { Table, Words, seen } from "../guided/notebook";
import type { PickItem } from "../shell/pick";
import type { LabMode } from "../shell/start-card";
import { GasFigure, Pair, trialRows } from "./figures";
import { GasScene, TOOLS, displaysOf, nextTool, padsOut, toolsOut, works, type GasApi } from "./scene";

// The gas laws lab (docs/labs/gas-laws-lab.md): Unit 8's kinetic theory and
// gas laws, from one hot particle to PV = nRT, on the shared guided page.

const WORDS: Word[] = [
  { after: "", word: "Kinetic energy", means: "the energy of motion." },
  { after: "warm", word: "Pressure (P)", means: "how hard the particles push on the walls when they hit them. Measured in atm." },
  { after: "warm", word: "Temperature (T)", means: "the average kinetic energy of the particles. Measured in kelvins, K." },
  { after: "chill", word: "Kinetic molecular theory", means: "everything is made of tiny particles that are always moving." },
  { after: "chill", word: "Kelvin (K)", means: "a temperature scale that starts at zero motion. K = °C + 273." },
  { after: "heat-free", word: "Volume (V)", means: "how much space the gas takes up. Measured in liters, L." },
  { after: "squeeze-more", word: "Directly proportional", means: "two things that go up and down together." },
  { after: "squeeze-more", word: "Inversely proportional", means: "when one goes up, the other goes down." },
  { after: "add-gas", word: "Mole (n)", means: "a counted amount of particles: 6.022 × 10²³ of them." },
  { after: "law-pressure", word: "Ideal gas law", means: "PV = nRT. It connects pressure, volume, moles and temperature." },
  { after: "law-pressure", word: "R", means: "a constant, 0.0821 L·atm/(mol·K). It never changes." },
];
const RULES = [
  { after: "heat-card", held: "V", pairs: "TP" },
  { after: "expand-card", held: "P", pairs: "TV" },
  { after: "squeeze-card", held: "T", pairs: "VP" },
] as const;
const SOLVED = [
  { after: "law-pressure", text: "P = nRT ÷ V" },
  { after: "law-pressure", text: "V = nRT ÷ P" },
  { after: "law-moles", text: "n = PV ÷ RT" },
];

function picksFor(api: GasApi, act: (a: StageAction) => void): Record<string, PickItem> {
  if (api.locked || (api.guided && !api.need)) return {};
  return Object.fromEntries(toolsOut(api).map((id) => [id, { label: TOOLS[id].button, activate: () => act({ type: "use", id }) }]));
}
const targetsFor = (api: GasApi): Record<string, Target> => Object.fromEntries(padsOut(api).map(({ id, at }) => [id, { at: at.clone().setY(0.05), top: 0.13 }]));

const ring = "ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500";
const button = (on: boolean) => `min-h-9 rounded-lg px-2.5 text-sm font-semibold ${ring} ${on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 enabled:hover:bg-slate-50 disabled:text-slate-400"}`;
const SCENES: { id: Stage["scene"]; name: string }[] = [
  { id: "cylinder", name: "Cylinder" },
  { id: "bottle", name: "Balloon on a bottle" },
  { id: "can", name: "Hot can" },
];
const nameOf = (id: ToolId, s: Stage) => {
  if (id === "pin" && s.scene === "cylinder") return s.piston === "free" ? "Lock the piston" : "Free the piston";
  if (s.scene === "bottle") return id === "heat" ? "Into hot water" : "Into ice water";
  return s.scene === "can" ? "Flip it into ice water" : TOOLS[id].button;
};
function GasButtons({ api, act, also }: { api: GasApi; act: (a: StageAction) => void; also?: React.ReactNode }) {
  const { stage } = api.bench;
  return (
    <div className="space-y-2">
      {!api.guided && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-slate-200 pb-2" role="group" aria-label="What to test">
          {SCENES.map((s) => (
            <button key={s.id} type="button" aria-pressed={stage.scene === s.id} onClick={() => act({ type: "scene", id: s.id })} className={button(stage.scene === s.id)} data-testid={`scene-${s.id}`}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Change the gas">
        {toolsOut(api).map((id) => (
          <button key={id} type="button" disabled={!api.guided && !works(stage, id)} onClick={() => act({ type: "use", id })} className={button(api.guided && api.need?.tool === id)} data-testid={`use-${id}`}>
            {nameOf(id, stage)}
          </button>
        ))}
        {also}
      </div>
    </div>
  );
}

/** The room's computer has narrow columns: "Heated", not "Heated, piston free". */
const shortRows = (b: Bench<Stage>) => {
  const { head, rows } = trialRows(b);
  return { head, rows: rows.map(([did, ...rest]) => [did.replace(/,.*| (to|by|out|1|back).*/, "").replace(/.*in (hot|ice) water/, (_, w) => (w === "hot" ? "Hot water" : "Ice water")), ...rest]) };
};
const EMPTY = "Each change you make is written down here.";
const KIT: LabKit<Stage, StageAction, Refusal, Need, Card, PartId> = {
  title: TITLE,
  freeHint: "Change anything, in any order",
  freeTip: "Drag something into the light, or choose below · drag the table to turn it",
  briefing: BRIEFING,
  opening: OPENING,
  parts: PARTS,
  makeSteps,
  rules: gasRules,
  freeStart: free(),
  viewerName: "the magnified gas",
  hologram: { displays: displaysOf },
  controls: [
    ["Drag something into the light, or click it", "Use it on the gas"],
    ["Click the table", "See the particles close up"],
  ],
  picks: picksFor,
  targets: targetsFor,
  next: nextTool,
  Scene: GasScene,
  Buttons: GasButtons,
  placesAlso: true,
  freeCardHidden: true,
  hasButtons: (api) => !api.guided || api.need !== null,
  Figure: GasFigure,
  freeFacts: (stage) => ({ title: stage.scene === "cylinder" ? "Gas in a cylinder" : stage.scene === "bottle" ? "Balloon on a bottle" : "Hot can", lines: gasFacts(stage), card: { show: "trials", last: 4 } }),
  describe: (stage, off) =>
    `Magnified view of the gas. ${displaysOf(stage, off)
      .map((d) => `${d.title}: ${d.value ?? "off"}`)
      .join(". ")}.${stage.scene === "cylinder" ? ` The piston is ${stage.piston}.` : ""}`,
  notebook: {
    tabs: [
      { id: "results", name: "Results", page: (b) => <Table of={trialRows(b)} empty={EMPTY} testId="results-table" /> },
      { id: "rules", name: "Rules", page: (b: Bench<Stage>) => (seen(b, RULES).length ? seen(b, RULES).map((r) => <Pair key={r.pairs} held={r.held} pairs={r.pairs} />) : <p className="text-sm text-slate-600">Each rule you find is written down here.</p>) },
      {
        id: "law",
        name: "PV = nRT",
        page: (b) =>
          seen(b, SOLVED).length ? (
            <div className="space-y-2 text-sm text-slate-800">
              <p className="text-base font-semibold text-slate-900">PV = nRT</p>
              {seen(b, SOLVED).map((s) => (
                <p key={s.text} className="font-semibold">
                  {s.text}
                </p>
              ))}
              <p>R = 0.0821, with atm, liters, moles and kelvins. K = °C + 273.</p>
              <p>On a calculator, put parentheses around the bottom when it has two numbers.</p>
            </div>
          ) : (
            <p className="text-sm text-slate-600">You&apos;ll find one equation that holds all of the rules. It goes here.</p>
          ),
      },
      { id: "words", name: "Words", page: (b) => <Words bench={b} words={WORDS} /> },
    ],
    first: (b) => (b.done.includes("law-pressure") ? "law" : "results"),
    count: (b) => b.tried.length + seen(b, RULES).length + seen(b, SOLVED).length,
    latest: (b) => ({ title: "What you tried", table: shortRows(b), empty: EMPTY }),
  },
};
/** The displays, for the tests. */
export const readOut = valuesOf;

export type GasRun = SavedRun<Stage>;
export default function GasLawsLab(props: { onlyMode?: LabMode | null; keep?: KeepRun<Stage> | null; backHref?: string; onLeave?: () => void; seed?: number }) {
  return <GuidedLab kit={KIT} {...props} />;
}
