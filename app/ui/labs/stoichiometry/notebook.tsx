"use client";

import { useState } from "react";
import { equationText, saltReaction, sig } from "@/lib/labs/stoichiometry/chem";
import { ownActual, ownGrams, ownLimit, ownMass, ownPercent } from "@/lib/labs/stoichiometry/lesson";
import { variantOf } from "@/lib/labs/stoichiometry/model";
import type { Run } from "@/lib/labs/stoichiometry/run";
import { SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";
import { ALL_SHOWN, LimitMap, MassMap, limitStage } from "./sums";

// The lab notebook (right edge, as in every lab): the masses, the student's
// own sums, and the words. It fills itself in as they're recorded.

type Tab = "data" | "sums" | "words";
const TABS: [Tab, string][] = [
  ["data", "Data"],
  ["sums", "Calculations"],
  ["words", "Words"],
];

const WORDS: { after: string; word: string; means: string }[] = [
  { after: "", word: "Reactant", means: "a substance used up in a reaction (left of the arrow)." },
  { after: "", word: "Product", means: "a substance made in a reaction (right of the arrow)." },
  { after: "", word: "Mole", means: "a counted amount of particles, 6.02 × 10²³ of them, the way a dozen is 12. Written mol." },
  { after: "", word: "Coefficient", means: "the number in front of a formula in a balanced equation. It counts moles." },
  { after: "", word: "Subscript", means: "the small number inside a formula. It counts atoms." },
  { after: "", word: "Mole ratio", means: "compares the moles of two substances, from their coefficients." },
  { after: "ratio", word: "Stoichiometry", means: "working out how much of each substance is used or made in a reaction." },
  { after: "", word: "Molar mass", means: "the mass of one mole of a substance, in g/mol." },
  { after: "own-moles", word: "BCA mole table", means: "the moles Before, the Change, and After. Moles only, never grams." },
  { after: "own-moles", word: "XS", means: "in excess: more than enough." },
  { after: "own-grams", word: "Theoretical yield", means: "the most product the reaction can make." },
  { after: "ran-out", word: "Limiting reactant", means: "the reactant that runs out first. It makes the least product and stops the reaction." },
  { after: "ran-out", word: "Excess reactant", means: "the reactant that's left over." },
  { after: "weigh-2", word: "Constant mass", means: "two weighings that agree after heating again: it's dry." },
  { after: "actual", word: "Actual yield", means: "the product you really got." },
  { after: "percent", word: "Percent yield", means: "actual yield ÷ theoretical yield × 100." },
];

const g = (n: number | null | undefined) => (n === null || n === undefined ? "" : `${n.toFixed(2)} g`);
/** The data table; in free play the sums come as soon as there's something to work with. */
function data(run: Run): [string, string, boolean?][] {
  const b = run.bench;
  const free = b.mode === "free_play";
  const has = (id: string) => (free ? b.rows.dishG !== null && b.rows.dishCarbonateG !== null : run.done.includes(id));
  const f = variantOf(b).formula;
  const dry = b.rows.dryG;
  const weighed = b.rows.dishG !== null && dry.length > 0;
  return [
    ["Empty dish", g(b.rows.dishG)],
    [`Dish and ${f}`, g(b.rows.dishCarbonateG)],
    [`${f}`, has("powder-mass") ? g(ownGrams(b)) : "", true],
    ["Theoretical yield of NaCl", has("own-grams") ? `${sig(ownMass(b).toGrams)} g` : "", true],
    ["Dish and salt, 1st heating", g(dry[0])],
    ["Dish and salt, 2nd heating", g(dry[1])],
    ...(dry.length > 2 ? ([["Dish and salt, 3rd heating", g(dry[2])]] as [string, string][]) : []),
    ["Actual yield of NaCl", (free ? weighed : has("actual")) ? g(ownActual(b)) : "", true],
    ["Percent yield", (free ? weighed && has("") : has("percent")) ? `${sig(ownPercent(b))}%` : "", true],
  ];
}

/** The computer's picture of the results. */
export const screenTable = (run: Run): ScreenTable => ({
  title: "Making salt: results",
  corner: "Measurement",
  columns: ["Value"],
  // Seven rows fit the screen: of the dry weighings, only the latest.
  rows: data(run)
    .filter(([label]) => !label.startsWith("Dish and salt") || label.startsWith("Dish and salt, 1st"))
    .map(([label, value, strong]) => (label.startsWith("Dish and salt") ? { label: "Dish and dry salt", values: [g(run.bench.rows.dryG.at(-1))] } : { label: label.replace(" of NaCl", ""), values: [value], strong })),
});

export function DataTable({ run }: { run: Run }) {
  return (
    <table className="w-full border-collapse text-sm tabular-nums" data-testid="data-table">
      <tbody>
        {data(run).map(([label, value, strong]) => (
          <tr key={label}>
            <th scope="row" className="border border-slate-300 bg-slate-50 px-2 py-1.5 text-left font-medium">
              {label}
            </th>
            <td className={`w-28 border border-slate-300 px-2 py-1.5 text-right ${strong ? "font-bold" : ""}`}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Notebook({ run, onClose }: { run: Run; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("data");
  const free = run.bench.mode === "free_play";
  const sums = run.done.includes("own-grams");
  return (
    <aside
      className="absolute top-16 right-3 bottom-3 z-40 flex w-[28rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl max-sm:inset-x-0 max-sm:top-14 max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      aria-label="Lab notebook"
      data-lab-panel
      data-testid="notebook"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
        {TABS.filter(([t]) => !free || t !== "sums").map(([t, name]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`rounded-t-lg px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`} onClick={() => setTab(t)} data-testid={`notebook-tab-${t}`}>
            {name}
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" className="px-2 py-1 text-sm text-slate-600 underline" onClick={onClose} data-testid="notebook-close">
          Close <span className="text-xs opacity-70">N</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "data" && (
          <>
            <p className="text-sm font-semibold text-slate-900">{equationText(saltReaction(run.bench.r.variant))}</p>
            <DataTable run={run} />
            <p className="text-sm text-slate-600">What you record is written down here.</p>
          </>
        )}
        {tab === "sums" &&
          (sums ? (
            <>
              <MassMap m={ownMass(run.bench)} shown={ALL_SHOWN(ownMass(run.bench))} />
              {run.done.includes("own-left") && <LimitMap l={ownLimit(run.bench)} shown={limitStage(4)} />}
            </>
          ) : (
            <p className="text-sm text-slate-600">Your mole table goes here once you&apos;ve finished it.</p>
          ))}
        {tab === "words" && (
          <dl className="space-y-2 text-sm">
            {WORDS.filter((w) => free || !w.after || run.done.includes(w.after)).map((w) => (
              <div key={w.word}>
                <dt className="inline font-semibold text-slate-900">{w.word}: </dt>
                <dd className="inline text-slate-700">{w.means}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </aside>
  );
}

/** The room's computer, up close: the same table. */
export function ComputerPage({ run }: { run: Run }) {
  return (
    <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
      <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">Making salt: results</p>
      <div className="flex-1 overflow-hidden px-5 pt-3">
        <DataTable run={run} />
      </div>
    </div>
  );
}
