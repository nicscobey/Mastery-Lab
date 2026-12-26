"use client";

import { useState } from "react";
import { NAMES, chargeOf, isotopeText, signed, valence, type Counts } from "@/lib/labs/atomic-structure/atoms";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import type { LabStep } from "@/lib/labs/atomic-structure/steps";
import { SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";

// The lab notebook (right edge, as in every lab): what each particle did,
// the atoms built so far, and the words. It fills itself in from what the
// student has recorded, and only once they have.

type Tab = "particles" | "atoms" | "words" | "why";
const TABS: [Tab, string][] = [
  ["particles", "Particles"],
  ["atoms", "Atoms"],
  ["words", "Words"],
  ["why", "Why"],
];

/** The steps whose finished atom is worth keeping. */
const KEPT = ["new-proton", "lithium", "beryllium", "arrows", "build-n", "carbon-13", "carbon-14", "chlorine-37", "cation", "anion", "build-s", "potassium", "calcium"];
export const atomsBuilt = (steps: readonly LabStep[], b: Bench): Counts[] =>
  KEPT.filter((id) => b.done.includes(id)).flatMap((id) => {
    const s = steps.find((x) => x.id === id);
    const c = s?.goal ?? s?.build;
    return c ? [c] : [];
  });

const recorded = (b: Bench) =>
  (["p", "n", "e"] as const).map((what) => {
    const a = b.answers[`${NAMES[what].one}-card`] ?? {};
    const of = (id: string) => (a[id]?.right ? a[id].given : "");
    return { name: NAMES[what].one, charge: of("charge"), mass: of("mass").replace("about ", "~"), where: of("where").replace("the ", "") };
  });

const WORDS: { after: string; word: string; means: string }[] = [
  { after: "", word: "Atom", means: "the smallest unit of an element." },
  { after: "", word: "Subatomic particles", means: "protons, neutrons and electrons: what atoms are made of." },
  { after: "proton", word: "Nucleus", means: "the center of the atom, with the protons and neutrons." },
  { after: "proton", word: "amu", means: "atomic mass unit, a unit small enough for particles. A proton or a neutron is about 1 amu." },
  { after: "proton", word: "Electron cloud", means: "the region around the nucleus, with the electrons." },
  { after: "electron-card", word: "Neutral", means: "no charge: as many electrons as protons." },
  { after: "identity", word: "Atomic number", means: "the number of protons. Every element has its own." },
  { after: "lithium", word: "Shell", means: "a layer of electrons. The first three hold 2, 8 and 8." },
  { after: "lithium", word: "Valence electrons", means: "the electrons in the outermost shell." },
  { after: "arrows", word: "Mass number", means: "protons + neutrons." },
  { after: "arrows", word: "Element notation", means: "the symbol, with the mass number top left, the atomic number bottom left and the charge top right." },
  { after: "carbon-13", word: "Isotopes", means: "atoms of the same element with different numbers of neutrons, such as C-12 and C-14." },
  { after: "atomic-mass", word: "Percent abundance", means: "the percent of an element's atoms, in nature, that are one isotope." },
  { after: "atomic-mass", word: "Relative mass", means: "an isotope's mass × its percent abundance, written as a decimal." },
  { after: "atomic-mass", word: "Atomic mass", means: "the weighted average mass of all an element's isotopes, in amu. It's the mass on the periodic table." },
  { after: "cation", word: "Ion", means: "an atom that has gained or lost electrons." },
  { after: "cation", word: "Cation", means: "a positive ion: it lost electrons." },
  { after: "anion", word: "Anion", means: "a negative ion: it gained electrons." },
  { after: "calcium", word: "Isoelectronic", means: "having the same number of electrons." },
];

/** For the curious: what the lab says simply, and what's behind it. Never asked about. */
const WHYS: { after: string; ask: string; answer: string }[] = [
  { after: "electron-card", ask: "Protons repel each other. Why doesn't the nucleus fly apart?", answer: "A stronger pull, the strong nuclear force, holds protons and neutrons together when they're almost touching. Neutrons add to that pull without adding any repulsion." },
  { after: "identity", ask: "Why can't a lab turn one element into another by adding a proton?", answer: "Ordinary chemical changes only move electrons. Changing the nucleus takes a nuclear reaction, like the ones inside stars." },
  { after: "lithium", ask: "Is it always 2, 8, 8?", answer: "No, that pattern works for the first 20 elements. The third shell can hold 18, but the fourth shell gets 2 electrons before the third fills up." },
  { after: "lithium", ask: "If electrons don't travel in circles, where are they?", answer: "Nobody can say exactly. The cloud shows where they're likely to be: the more dots, the more likely." },
  { after: "atomic-mass", ask: "Cl-35 has mass number 35. Why is its mass 34.97 amu?", answer: "A proton and a neutron are each slightly more than 1 amu, but some mass is given up as energy when they join into a nucleus. So an isotope's mass is close to its mass number, not equal to it." },
  { after: "cation", ask: "Why do atoms form ions?", answer: "A full outermost shell is a low-energy, stable arrangement. For atoms like aluminum, losing a few electrons to something that takes them is the easiest way there. Eight outer electrons are called an octet." },
  { after: "calcium", ask: "Ar, K⁺ and Ca²⁺ have the same electrons. Are they the same size?", answer: "No. Calcium's 20 protons pull on the same 18 electrons harder than argon's 18 protons do, so Ca²⁺ is the smallest of the three." },
];

/** The computer's picture of the results. */
export function screenTable(steps: readonly LabStep[], b: Bench): ScreenTable {
  const atoms = atomsBuilt(steps, b).slice(-6);
  if (!b.done.includes("identity") || atoms.length === 0) {
    const r = recorded(b);
    return {
      title: "Subatomic particles",
      corner: "Particle",
      columns: ["proton", "neutron", "electron"],
      rows: [
        { label: "Charge", values: r.map((x) => x.charge) },
        { label: "Mass", values: r.map((x) => x.mass) },
        { label: "Location", values: r.map((x) => x.where.replace("electron cloud", "cloud")) },
      ],
    };
  }
  return {
    title: "Atoms and ions built",
    corner: "Atom or ion",
    columns: atoms.map(isotopeText),
    rows: [
      { label: "Protons", values: atoms.map((c) => String(c.p)) },
      { label: "Neutrons", values: atoms.map((c) => String(c.n)) },
      { label: "Electrons", values: atoms.map((c) => String(c.e)) },
      { label: "Charge", values: atoms.map((c) => signed(chargeOf(c))), strong: true },
    ],
  };
}

const th = "border border-slate-300 bg-slate-100 px-2 py-1.5 text-left font-semibold";
const td = "border border-slate-300 px-2 py-1.5";

function ParticleTable({ bench }: { bench: Bench }) {
  return (
    <table className="w-full border-collapse text-sm" data-testid="particle-table">
      <thead>
        <tr>
          {["Particle", "Charge", "Mass", "Location"].map((h) => (
            <th key={h} className={th}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {recorded(bench).map((r) => (
          <tr key={r.name}>
            <th scope="row" className={th}>
              {r.name}
            </th>
            <td className={td}>{r.charge}</td>
            <td className={td}>{r.mass}</td>
            <td className={td}>{r.where}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AtomTable({ atoms }: { atoms: Counts[] }) {
  if (!atoms.length) return <p className="text-sm text-slate-600">Each atom you finish building is written down here.</p>;
  return (
    <table className="w-full border-collapse text-sm tabular-nums" data-testid="atom-table">
      <thead>
        <tr>
          {["Atom", "Protons", "Neutrons", "Electrons", "Charge", "Valence"].map((h) => (
            <th key={h} className={`${th} px-1.5 text-xs max-sm:px-0.5 max-sm:text-center max-sm:text-[11px]`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {atoms.map((c, i) => (
          <tr key={i}>
            <th scope="row" className={`${th} text-base max-sm:px-1 max-sm:text-sm`}>
              {isotopeText(c)}
            </th>
            {[c.p, c.n, c.e, signed(chargeOf(c)), valence(c.e)].map((v, j) => (
              <td key={j} className={`${td} text-center`}>
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AtomNotebook({ steps, bench, onClose }: { steps: readonly LabStep[]; bench: Bench; onClose: () => void }) {
  const atoms = atomsBuilt(steps, bench);
  const [tab, setTab] = useState<Tab>(bench.done.includes("identity") ? "atoms" : "particles");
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
        {tab === "particles" && (
          <>
            <ParticleTable bench={bench} />
            <p className="text-sm text-slate-600">What you record on the cards is written down here.</p>
          </>
        )}
        {tab === "atoms" && <AtomTable atoms={atoms} />}
        {tab === "why" &&
          (bench.done.includes(WHYS[0].after) ? (
            <dl className="space-y-3 text-sm" data-testid="whys">
              {WHYS.filter((w) => bench.done.includes(w.after)).map((w) => (
                <div key={w.ask}>
                  <dt className="font-semibold text-slate-900">{w.ask}</dt>
                  <dd className="mt-0.5 text-slate-700">{w.answer}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-slate-600">Extra questions and answers show up here as you go.</p>
          ))}
        {tab === "words" && (
          <dl className="space-y-2 text-sm">
            {WORDS.filter((w) => !w.after || bench.done.includes(w.after)).map((w) => (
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

/** The room's computer, up close: the same tables. */
export function ComputerPage({ steps, bench }: { steps: readonly LabStep[]; bench: Bench }) {
  const atoms = atomsBuilt(steps, bench);
  const second = bench.done.includes("identity");
  return (
    <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
      <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">{second ? "Atoms and ions built" : "Subatomic particles"}</p>
      <div className="flex-1 overflow-hidden px-5 pt-4">{second ? <AtomTable atoms={atoms.slice(-8)} /> : <ParticleTable bench={bench} />}</div>
    </div>
  );
}
