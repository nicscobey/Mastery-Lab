"use client";

import { useState } from "react";
import type { Factor } from "@/lib/labs/mole-conversions/chain";
import type { Bench, Sample } from "@/lib/labs/mole-conversions/model";
import { SUBSTANCES, capital, formulaOf, mass3, molarMass, molesOf, particlesOf, sci, three, type Substance, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";
import { Fraction } from "./chain-view";

// The lab notebook (right edge, as in every lab): the samples weighed so
// far, the conversions, and the words. It fills itself in from what the
// student has done, and only once they have. The challenge's samples aren't
// written down: what they'd show is the question.

type Tab = "samples" | "conversions" | "words";
const TABS: [Tab, string][] = [
  ["samples", "Samples"],
  ["conversions", "Conversions"],
  ["words", "Words"],
];

/** The steps whose sample is worth keeping (a mass still to convert waits for its card). */
const KEPT: [step: string, after: string][] = [
  ["fill-al", "fill-al"],
  ["fill-nacl", "fill-nacl"],
  ["weigh-water", "weigh-water"],
  ["weigh-al", "weigh-al"],
  ["weigh-nacl", "mass-moles"],
  ["weigh-atoms", "weigh-atoms"],
  ["mass-particles", "mass-particles"],
];
export const samplesKept = (b: Bench): Sample[] => KEPT.flatMap(([step, after]) => (b.done.includes(after) && b.recorded[step] ? [b.recorded[step]] : []));

const MASSES: [SubstanceId, string][] = [["al", "fill-al"], ["nacl", "fill-nacl"], ["water", "molar-water"], ["cu", "final-weigh-moles"], ["nahco3", "final-mass-moles"], ["citric", "final-mass-particles"]];
const massesFound = (b: Bench): Substance[] => MASSES.filter(([, after]) => b.done.includes(after)).map(([id]) => SUBSTANCES[id]);

const { nacl } = SUBSTANCES;
const TURNS: { after: string; from: string; to: string; factors: Factor[] }[] = [
  { after: "moles-mass", from: "Moles", to: "mass", factors: ["g/mol"] },
  { after: "mass-moles", from: "Mass", to: "moles", factors: ["mol/g"] },
  { after: "moles-particles", from: "Moles", to: "particles", factors: ["p/mol"] },
  { after: "particles-moles", from: "Particles", to: "moles", factors: ["mol/p"] },
  { after: "particles-mass", from: "Particles", to: "mass", factors: ["mol/p", "g/mol"] },
  { after: "mass-particles", from: "Mass", to: "particles", factors: ["mol/g", "p/mol"] },
];

const WORDS: { after: string; word: string; means: string }[] = [
  { after: "tare", word: "Tare", means: "to set a balance to zero, so it leaves out the mass of the container." },
  { after: "fill-al", word: "Mole (mol)", means: "a counting unit: 6.02 × 10²³ particles." },
  { after: "fill-al", word: "Avogadro’s number", means: "6.02 × 10²³, the number of particles in one mole." },
  { after: "kinds", word: "Representative particle", means: "what a substance is made of, and what a mole of it counts." },
  { after: "kinds", word: "Atom", means: "the representative particle of most elements, such as Al." },
  { after: "kinds", word: "Molecule", means: "the representative particle of a covalent compound, such as H₂O, and of the seven elements that come in pairs: H₂, N₂, O₂, F₂, Cl₂, Br₂ and I₂." },
  { after: "kinds", word: "Formula unit", means: "the simplest whole-number ratio of ions in an ionic compound, such as NaCl." },
  { after: "fill-nacl", word: "Molar mass", means: "the mass of one mole of a substance, in g/mol. For an element, it’s the same number as the atomic mass." },
  { after: "molar-water", word: "Subscript", means: "the small number after an element in a formula: how many of its atoms there are." },
  { after: "moles-mass", word: "Conversion factor", means: "two equal amounts written as a fraction. Multiplying by it changes the unit, not the amount." },
  { after: "moles-mass", word: "Cancel", means: "a unit on the top and on the bottom cancels, and is crossed out." },
];

/** The computer's picture of the results. */
export function screenTable(b: Bench): ScreenTable {
  const kept = samplesKept(b).slice(-5);
  const s = kept.map((k) => SUBSTANCES[k.of]);
  return {
    title: "Samples weighed",
    corner: "Substance",
    columns: kept.length ? s.map(formulaOf) : ["–", "–", "–"],
    rows: [
      { label: "Mass (g)", values: kept.map((k) => k.grams.toFixed(2)) },
      { label: "Moles", values: kept.map((k, i) => three(molesOf(s[i], k.grams))), strong: true },
      { label: "Particles (× 10²³)", values: kept.map((k, i) => (particlesOf(s[i], k.grams) / 1e23).toFixed(2)) },
    ],
  };
}

const th = "border border-slate-300 bg-slate-100 px-2 py-1.5 text-left font-semibold";
const td = "border border-slate-300 px-2 py-1.5 whitespace-nowrap";

function SampleTable({ samples }: { samples: Sample[] }) {
  if (!samples.length) return <p className="text-sm text-slate-600">In the guided lab, each sample you weigh is written down here.</p>;
  return (
    <table className="w-full border-collapse text-sm tabular-nums" data-testid="sample-table">
      <thead>
        <tr>
          {["Sample", "Mass (g)", "Moles", "Particles"].map((h) => (
            <th key={h} className={th}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {samples.map((k, i) => {
          const s = SUBSTANCES[k.of];
          return (
            <tr key={i}>
              <th scope="row" className={th}>
                {formulaOf(s)}
              </th>
              <td className={td}>{k.grams.toFixed(2)}</td>
              <td className={td}>{three(molesOf(s, k.grams))}</td>
              <td className={td}>{sci(particlesOf(s, k.grams))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function MoleNotebook({ bench, onClose }: { bench: Bench; onClose: () => void }) {
  const turns = TURNS.filter((t) => bench.done.includes(t.after));
  const masses = massesFound(bench);
  const [tab, setTab] = useState<Tab>(turns.length ? "conversions" : "samples");
  return (
    <aside
      className="absolute top-16 right-3 bottom-3 z-40 flex w-[28rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl max-sm:inset-x-0 max-sm:top-14 max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      aria-label="Lab notebook"
      data-lab-panel
      data-testid="notebook"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
        {TABS.map(([t, name]) => (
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
        {tab === "samples" && <SampleTable samples={samplesKept(bench)} />}
        {tab === "conversions" && (
          <>
            {turns.length === 0 && <p className="text-sm text-slate-600">Each conversion you learn is written down here.</p>}
            {turns.length > 0 && (
              <ul className="space-y-2" data-testid="conversions">
                {turns.map((t) => (
                  <li key={t.after} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-900 ring-1 ring-slate-200">
                    <p className="font-semibold">
                      {t.from} to {t.to} <span className="font-medium text-slate-600">(with NaCl)</span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                      {t.from.toLowerCase()}
                      {t.factors.map((f) => (
                        <span key={f} className="inline-flex items-center gap-1.5">
                          × <Fraction f={f} of={nacl} />
                        </span>
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {masses.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Molar masses found</h3>
                <ul className="mt-1 text-sm text-slate-800 tabular-nums">
                  {masses.map((s) => (
                    <li key={s.id}>
                      {capital(s.name)}, {formulaOf(s)}: <span className="font-semibold">{mass3(molarMass(s))} g/mol</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {tab === "words" && (
          <dl className="space-y-2 text-sm">
            {WORDS.filter((w) => bench.done.includes(w.after)).map((w) => (
              <div key={w.word}>
                <dt className="inline font-semibold text-slate-900">{w.word}: </dt>
                <dd className="inline text-slate-700">{w.means}</dd>
              </div>
            ))}
            {!bench.done.includes("tare") && <p className="text-slate-600">New words are written down here as you meet them.</p>}
          </dl>
        )}
      </div>
    </aside>
  );
}

/** The room's computer, up close: the same table. */
export function ComputerPage({ bench }: { bench: Bench }) {
  return (
    <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
      <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">Samples weighed</p>
      <div className="flex-1 overflow-hidden px-5 pt-4">
        <SampleTable samples={samplesKept(bench)} />
      </div>
    </div>
  );
}
