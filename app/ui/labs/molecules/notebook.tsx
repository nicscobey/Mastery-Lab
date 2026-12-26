"use client";

import { useState } from "react";
import { BOND_TYPES, bondType, deltaEN, domainsOf, hasPolarBonds, isPolar, moleculeOf, shapeOf, shapeOfMolecule, strongestForce, type Domains, type El, type MoleculeId } from "@/lib/labs/molecules/chem";
import type { Bench } from "@/lib/labs/molecules/model";
import { SCREEN_H, SCREEN_W, type ScreenTable } from "../shell/monitor";
import { degrees } from "./bench";

// The lab notebook (right edge, as in every lab): the shapes built, the
// bonds and molecules tested, the forces, and the words. It fills itself in
// from what the student has done, and only once they have.

type Tab = "shapes" | "polarity" | "forces" | "words";
const TABS: [Tab, string][] = [
  ["shapes", "Shapes"],
  ["polarity", "Polarity"],
  ["forces", "Forces"],
  ["words", "Words"],
];

const SHAPES_AT: { after: string; domains: Domains }[] = [
  { after: "two", domains: { atoms: 2, pairs: 0 } },
  { after: "three", domains: { atoms: 3, pairs: 0 } },
  { after: "bent-three", domains: { atoms: 2, pairs: 1 } },
  // Four atoms is the card's question, so it's written down once that's answered.
  { after: "domains-card", domains: { atoms: 4, pairs: 0 } },
  { after: "pyramid", domains: { atoms: 3, pairs: 1 } },
  { after: "bent", domains: { atoms: 2, pairs: 2 } },
];
const BONDS_AT: { after: string; bond: readonly [El, El] }[] = [
  { after: "swap-h", bond: ["Cl", "Cl"] },
  { after: "hcl-type", bond: ["H", "Cl"] },
  { after: "ch-type", bond: ["C", "H"] },
  { after: "hf-type", bond: ["H", "F"] },
];
const MOLECULES_AT: { after: string; id: MoleculeId }[] = [
  { after: "co2-field", id: "co2" },
  { after: "h2o-field", id: "h2o" },
  { after: "ch3cl-field", id: "ch3cl" },
  { after: "ch4-card", id: "ch4" },
  { after: "nh3-card", id: "nh3" },
];
const FORCES_AT: { after: string; id: MoleculeId }[] = [
  { after: "ch4-heat", id: "ch4" },
  { after: "ch3cl-heat", id: "ch3cl" },
  { after: "h2o-heat", id: "h2o" },
  { after: "co2-force", id: "co2" },
  { after: "nh3-force", id: "nh3" },
];
const WORDS: { after: string; word: string; means: string }[] = [
  { after: "", word: "Lewis structure", means: "a flat drawing of a molecule. A line is a shared pair of electrons, and two dots are a lone pair." },
  { after: "", word: "Valence electrons", means: "the electrons in an atom's outer shell. They're the ones that make bonds." },
  { after: "swap-k", word: "Ionic bond", means: "one atom takes electrons from the other, and the two ions attract." },
  { after: "", word: "Molecule", means: "two or more atoms joined by covalent bonds." },
  { after: "two", word: "Electron domain", means: "a region around an atom where electrons are found: a lone pair, or a bond of any kind (single, double or triple)." },
  { after: "four", word: "VSEPR", means: "Valence Shell Electron Pair Repulsion: electron pairs repel, so domains spread as far apart as they can." },
  { after: "four", word: "Molecular geometry", means: "the 3D arrangement of the atoms in a molecule." },
  { after: "pyramid", word: "Lone pair", means: "two valence electrons that aren't shared in a bond." },
  { after: "swap-h", word: "Electronegativity (EN)", means: "how strongly an atom attracts shared electrons in a bond." },
  { after: "swap-h", word: "Partial charge (δ+, δ−)", means: "a small charge from unequal sharing. The more electronegative atom is δ−." },
  { after: "hcl-type", word: "ΔEN", means: "the difference between two atoms' electronegativities. Up to 0.4 nonpolar covalent, up to 1.7 polar covalent, above 1.7 ionic (unless both are nonmetals)." },
  { after: "hbr-arrow", word: "Bond dipole", means: "an arrow from the δ+ atom toward the δ− atom." },
  { after: "co2-field", word: "Nonpolar molecule", means: "its bond dipoles cancel, or it has none." },
  { after: "h2o-field", word: "Polar molecule", means: "its bond dipoles don't cancel, so it has a δ+ end and a δ− end." },
  { after: "ch4-heat", word: "Intermolecular force (IMF)", means: "an attraction between molecules." },
  { after: "ch4-heat", word: "London dispersion", means: "a weak attraction from temporary shifts in electrons. All molecules have it, and bigger ones have more." },
  { after: "ch4-heat", word: "Boiling point", means: "the temperature where a liquid's molecules have enough energy to get away from each other." },
  { after: "ch3cl-face", word: "Dipole–dipole", means: "the δ+ end of one polar molecule attracted to the δ− end of another." },
  { after: "h2o-face", word: "Hydrogen bonding", means: "a strong dipole–dipole attraction: H bonded to F, O or N, attracted to an F, O or N in a molecule nearby." },
];

const has = <T extends { after: string }>(b: Bench, list: readonly T[]) => list.filter((x) => !x.after || b.done.includes(x.after));
/** How many shapes, molecules and pairs are written down. */
export const recordedCount = (b: Bench) => has(b, SHAPES_AT).length + has(b, BONDS_AT).length + has(b, MOLECULES_AT).length + has(b, FORCES_AT).length;

type Rows = { head: string[]; rows: string[][] };
const shapeRows = (b: Bench): Rows => ({
  head: ["Domains", "Atoms", "Lone pairs", "Shape", "Angle"],
  rows: has(b, SHAPES_AT).map(({ domains: d }) => [String(d.atoms + d.pairs), String(d.atoms), String(d.pairs), shapeOf(d)!.shape, shapeOf(d)!.angle]),
});
const bondRows = (b: Bench): Rows => ({ head: ["Bond", "ΔEN", "Type"], rows: has(b, BONDS_AT).map(({ bond: [x, y] }) => [`${x}–${y}`, deltaEN(x, y).toFixed(2), bondType(x, y)]) });
const moleculeRows = (b: Bench): Rows => ({
  head: ["Molecule", "Shape", "Polar bonds?", "In the field", "Molecule is"],
  rows: has(b, MOLECULES_AT).map(({ id }) => {
    const m = moleculeOf(id);
    return [m.formula, shapeOf(domainsOf(m))?.shape ?? shapeOfMolecule(m).shape, hasPolarBonds(m) ? "yes" : "no", isPolar(m) ? "turned" : "no turn", isPolar(m) ? "polar" : "nonpolar"];
  }),
});
const forceRows = (b: Bench): Rows => ({
  head: ["Molecule", "Strongest force", "Came apart at"],
  rows: has(b, FORCES_AT).map(({ id }) => {
    const m = moleculeOf(id);
    return [m.formula, strongestForce(m), m.boils === undefined ? "not tested" : degrees(m.boils)];
  }),
});

/** The newest table with something in it, for the room's computer. */
function latest(b: Bench): { title: string; table: Rows } {
  const forces = forceRows(b);
  if (forces.rows.length) return { title: "Forces between molecules", table: forces };
  const molecules = moleculeRows(b);
  if (molecules.rows.length) return { title: "Molecules in the field", table: molecules };
  return { title: "Molecular shapes", table: shapeRows(b) };
}
/** Shorter words, to fit the screen's narrow columns. */
const short = (s: string) => s.replace("trigonal", "trig.").replace("London dispersion", "London").replace("hydrogen bonding", "H-bonding");
/** The computer's picture of the results: the last three, a column each. */
export function screenTable(b: Bench): ScreenTable {
  const { title, table } = latest(b);
  const rows = table.rows.slice(-3);
  const columns = rows.length ? rows : [["", "", "", "", ""]];
  return { title, corner: table.head[0], columns: columns.map((r) => r[0]), rows: table.head.slice(1).map((label, i) => ({ label, values: columns.map((r) => short(r[i + 1] ?? "")), strong: i === table.head.length - 2 })) };
}

function Table({ of, empty, testId }: { of: Rows; empty: string; testId: string }) {
  if (!of.rows.length) return <p className="text-sm text-slate-600">{empty}</p>;
  const cell = "border border-slate-300 px-2 py-1.5 max-sm:px-1";
  return (
    <table className="w-full border-collapse text-sm" data-testid={testId}>
      <thead>
        <tr>
          {of.head.map((h) => (
            <th key={h} className={`${cell} bg-slate-100 text-left text-xs font-semibold`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {of.rows.map((r) => (
          <tr key={r.join()}>
            {r.map((v, i) => (
              <td key={i} className={`${cell} ${i === 0 ? "bg-slate-50 font-semibold" : ""}`}>
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const newestTab = (b: Bench): Tab => (has(b, FORCES_AT).length ? "forces" : has(b, BONDS_AT).length ? "polarity" : "shapes");

export function MoleculeNotebook({ bench, onClose }: { bench: Bench; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(() => newestTab(bench));
  return (
    <aside
      className="absolute top-16 right-3 bottom-3 z-40 flex w-[29rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl max-sm:inset-x-0 max-sm:top-14 max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-none"
      aria-label="Lab notebook"
      data-lab-panel
      data-testid="notebook"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 pt-3" role="tablist">
        {TABS.map(([t, name]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`rounded-t-lg px-3 py-1.5 text-sm font-medium max-sm:px-2 ${tab === t ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`} onClick={() => setTab(t)} data-testid={`notebook-tab-${t}`}>
            {name}
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" className="px-2 py-1 text-sm text-slate-600 underline" onClick={onClose} data-testid="notebook-close">
          Close <span className="text-xs opacity-70">N</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {tab === "shapes" && <Table of={shapeRows(bench)} empty="Each shape you make is written down here." testId="shape-table" />}
        {tab === "polarity" && (
          <>
            <Table of={bondRows(bench)} empty="Each bond you classify is written down here." testId="bond-table" />
            <Table of={moleculeRows(bench)} empty={`Then each molecule you test. Bonds are ${BOND_TYPES.join(", ")}; molecules are polar or nonpolar.`} testId="molecule-table" />
          </>
        )}
        {tab === "forces" && <Table of={forceRows(bench)} empty="Each pair of molecules is written down here." testId="force-table" />}
        {tab === "words" && (
          <dl className="space-y-2 text-sm">
            {has(bench, WORDS).map((w) => (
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

/** The room's computer, up close: the newest table. */
export function ComputerPage({ bench }: { bench: Bench }) {
  const { title, table } = latest(bench);
  return (
    <div style={{ width: SCREEN_W, height: SCREEN_H }} className="flex flex-col overflow-hidden rounded-[3px] bg-white font-sans text-slate-900 select-none" data-testid="results-screen">
      <p className="bg-brand-600 px-5 py-2.5 text-lg font-semibold tracking-wide text-white">{title}</p>
      <div className="flex-1 overflow-hidden px-5 pt-4">
        <Table of={table} empty="Each shape you make is written down here." testId="screen-table" />
      </div>
    </div>
  );
}
