"use client";

import { RULES, ionOf, ionText, ionsOf, isSoluble, lookOf, mix, netText, pairOf, solutionOf, spectators, times, type Compound, type IonCount, type IonId, type Mix, type SolutionId } from "@/lib/labs/ions/chem";
import type { Bench } from "@/lib/labs/guided/engine";
import type { Stage } from "@/lib/labs/ions/stage";
import type { Card } from "@/lib/labs/ions/steps";
import { Table } from "../guided/notebook";
import type { Rows } from "../guided/kit";
import { ION_COLORS } from "./places";

// The pictures on the cards: where each number and each ion comes from, with
// arrows from one form of the equation to the next.

export function IonsFigure({ card, bench }: { card: Card; bench: Bench<Stage> }) {
  if (!card) return null;
  switch (card.show) {
    case "split":
      return <Split c={solutionOf(card.of)} ask={!!card.ask} />;
    case "swap":
      return <Swap m={mix(...card.pair)} />;
    case "rules":
      return <Chart />;
    case "table":
      return (
        <div className="mt-2">
          <Table of={mixRows(bench, (p) => p.includes("NaOH") && !p.includes("CuNO32"))} empty="Each mix you test is written down here." testId="mix-table" />
        </div>
      );
    case "equations":
      return <Equations m={mix(...card.pair)} upTo={card.upTo} cross={!!card.cross} blank={card.blank} />;
  }
}

/** What's been mixed, one row each. */
export const mixRows = (b: Bench<Stage>, keep: (p: readonly SolutionId[]) => boolean = () => true): Rows => ({
  head: ["Mixed", "What you saw", "Precipitate"],
  rows: b.tried
    .map(pairOf)
    .filter(keep)
    .map((p) => {
      const m = mix(...p);
      return [`${m.a.formula} + ${m.b.formula}`, lookOf(m), m.solid?.formula ?? "No Rxn"];
    }),
});

const INK = "#1f2d3d";
const ARROW = "#0a6ed1";
const SOFT = "#5d6b7a";
function Head({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" fill={ARROW} />
      </marker>
    </defs>
  );
}

/** A formula, then its ions, with an arrow from each subscript to the number in front of its ion. */
function Split({ c, ask }: { c: Compound; ask: boolean }) {
  const poly = (id: IonId, n: number) => (ionOf(id).poly && n > 1 ? `(${ionOf(id).formula})` : ionOf(id).formula);
  const sides = ([["cation", 92], ["anion", 228]] as const).map(([side, x]) => {
    const id = c[side];
    const n = side === "cation" ? c.cations : c.anions;
    return { id, n, x, name: poly(id, n) };
  });
  const say = ask ? `${c.formula} splits into ${ionText(c.cation)} and ${ionText(c.anion)}. How many of each is the question.` : `${c.formula} splits into ${sides.map((s) => `${s.n} ${ionText(s.id)}`).join(" and ")}. Each subscript becomes a coefficient.`;
  return (
    <svg viewBox="0 0 320 172" className="mt-2 w-full max-sm:mx-auto max-sm:max-w-64" role="img" aria-label={say} data-testid="split-figure">
      <Head id="split-head" />
      {sides.map(({ id, n, x, name }) => (
        <g key={id}>
          <rect x={x - 58} y={8} width={116} height={46} rx={10} fill="#f1f5f9" stroke="#cbd5e1" />
          <text x={x} y={40} textAnchor="middle" fontSize={26} fontWeight={700} fill={INK}>
            {name}
            {n > 1 && (
              <tspan fontSize={18} dy={6} fill={ARROW}>
                {n}
              </tspan>
            )}
          </text>
          <path d={`M${x} 60 V104`} stroke={ARROW} strokeWidth={2.5} fill="none" markerEnd="url(#split-head)" />
          <text x={x + 8} y={86} fontSize={11.5} fill={SOFT}>
            {n > 1 ? `subscript ${n}` : "no subscript: 1"}
          </text>
          <rect x={x - 58} y={110} width={116} height={42} rx={21} fill={ION_COLORS[id]} />
          <text x={x} y={138} textAnchor="middle" fontSize={21} fontWeight={700} fill="#fff" stroke="#16202b" strokeWidth={0.4}>
            {ask ? "? " : n > 1 ? `${n} ` : ""}
            {ionText(id)}
          </text>
        </g>
      ))}
      <text x={160} y={138} textAnchor="middle" fontSize={20} fontWeight={700} fill={INK}>
        +
      </text>
      <text x={160} y={168} textAnchor="middle" fontSize={11.5} fill={SOFT}>
        {ask ? "How many of each?" : "The subscript becomes a coefficient, in front."}
      </text>
    </svg>
  );
}

/** Two compounds, their ions, and who each cation goes with next. */
function Swap({ m }: { m: Mix }) {
  const chip = (id: IonId, x: number, y: number) => (
    <g key={`${id}-${y}`}>
      <rect x={x - 29} y={y} width={58} height={30} rx={15} fill={ION_COLORS[id]} />
      <text x={x} y={y + 21} textAnchor="middle" fontSize={15.5} fontWeight={700} fill="#fff">
        {ionText(id)}
      </text>
    </g>
  );
  const [p, q] = m.products;
  return (
    <svg viewBox="0 -20 320 234" className="mt-1 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label={`${m.a.formula} and ${m.b.formula} trade partners. ${ionText(p.cation)} goes with ${ionText(p.anion)} to make ${p.formula}, and ${ionText(q.cation)} goes with ${ionText(q.anion)} to make ${q.formula}.`} data-testid="swap-figure">
      <Head id="swap-head" />
      <text x={160} y={-7} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={SOFT}>
        Example: how {m.a.formula} and {m.b.formula} trade partners
      </text>
      <text x={78} y={18} textAnchor="middle" fontSize={16} fontWeight={700} fill={INK}>
        {m.a.formula}
      </text>
      <text x={242} y={18} textAnchor="middle" fontSize={16} fontWeight={700} fill={INK}>
        {m.b.formula}
      </text>
      {chip(m.a.cation, 46, 30)}
      {chip(m.a.anion, 110, 30)}
      {chip(m.b.cation, 210, 30)}
      {chip(m.b.anion, 274, 30)}
      <g stroke={ARROW} strokeWidth={2.2} fill="none" markerEnd="url(#swap-head)">
        <path d="M46 64 V126" markerEnd="url(#swap-head)" />
        <path d="M274 64 C262 98 130 92 112 126" markerEnd="url(#swap-head)" />
        <path d="M210 64 V126" markerEnd="url(#swap-head)" />
        <path d="M110 64 C124 98 256 92 272 126" markerEnd="url(#swap-head)" />
      </g>
      {chip(p.cation, 46, 132)}
      {chip(p.anion, 110, 132)}
      {chip(q.cation, 210, 132)}
      {chip(q.anion, 274, 132)}
      <text x={78} y={186} textAnchor="middle" fontSize={18} fontWeight={700} fill={INK}>
        {p.formula}
      </text>
      <text x={242} y={186} textAnchor="middle" fontSize={18} fontWeight={700} fill={INK}>
        {q.formula}
      </text>
      <text x={160} y={208} textAnchor="middle" fontSize={11.5} fill={SOFT}>
        Each cation goes with the other compound&apos;s anion.
      </text>
    </svg>
  );
}

/** The class's solubility chart, in short. */
export function Chart() {
  return (
    <div className="mt-2 space-y-2 text-xs" data-testid="solubility-chart">
      {([true, false] as const).map((soluble) => (
        <table key={String(soluble)} className="w-full border-collapse">
          <caption className={`rounded-t-md px-2 py-1 text-left font-semibold text-white ${soluble ? "bg-brand-700" : "bg-slate-700"}`}>{soluble ? "SOLUBLE: dissolves, stays (aq)" : "INSOLUBLE: a precipitate, (s)"}</caption>
          <tbody>
            {RULES.filter((r) => r.soluble === soluble).map((r) => (
              <tr key={r.id} className="border border-slate-300">
                <th scope="row" className="w-[42%] bg-slate-50 px-2 py-1 text-left font-semibold text-slate-900">
                  {r.what}
                </th>
                <td className="px-2 py-1 text-slate-700">{r.except ? `except ${r.except}` : "always"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

const tag = "inline-block rounded px-1 font-semibold whitespace-nowrap";
/** The molecular equation; each (aq) compound split, by an arrow; then the spectators crossed out, and what's left. */
export function Equations({ m, upTo, cross = false, blank }: { m: Mix; upTo: "molecular" | "complete" | "net"; cross?: boolean; blank?: "coefficients" | "ions" }) {
  const watch = spectators(m);
  const coefficient = (n: number) => (n === 1 ? "" : blank === "coefficients" ? "? " : `${n} `);
  const terms = [m.a, m.b, ...m.products].map((c, i) => ({ c, n: m.n[i], solid: c === m.solid }));
  const molecular = terms.map(({ c, n }) => `${coefficient(n)}${c.formula}${isSoluble(c) ? "(aq)" : "(s)"}`);
  const ion = (i: IonCount) => (
    <span key={i.id} className={`${tag} ${cross && watch.includes(i.id) ? "text-slate-500 line-through decoration-red-600 decoration-2" : cross ? "bg-amber-100 text-slate-900" : "text-slate-900"}`}>
      {blank === "ions" && i.n > 1 ? `? ${ionText(i.id)}` : times(i.n, ionText(i.id))}
      <span className="font-normal">(aq)</span>
    </span>
  );
  const row = ({ c, n, solid }: (typeof terms)[number], i: number) => (
    <tr key={c.formula}>
      <td className="py-1 pr-1 text-right font-semibold whitespace-nowrap text-slate-900">{molecular[i]}</td>
      <td className="px-0.5 text-center text-lg leading-none font-bold text-brand-600" aria-label="becomes">
        ⟶
      </td>
      <td className="py-1 pl-1">
        {solid ? (
          <>
            <span className={`${tag} ${cross ? "bg-amber-100" : ""} text-slate-900`}>
              {times(n, c.formula)}
              <span className="font-normal">(s)</span>
            </span>
            {!cross && <span className="block pl-1 text-xs text-slate-600">a solid, so it stays together</span>}
          </>
        ) : (
          ionsOf(c, n).map((x, k) => [k > 0 && <span key="+"> + </span>, ion(x)])
        )}
      </td>
    </tr>
  );
  const side = (name: string, from: number) => (
    <>
      <tr>
        <th colSpan={3} scope="rowgroup" className="pt-1.5 text-left text-xs font-semibold text-slate-600">
          {name}
        </th>
      </tr>
      {terms.slice(from, from + 2).map((t, i) => row(t, from + i))}
    </>
  );
  return (
    <div className="mt-2 text-sm" data-testid="equations-figure">
      <p className="text-xs font-semibold text-slate-600">Molecular equation</p>
      <p className="font-semibold text-slate-900">
        <span className="whitespace-nowrap">
          {molecular[0]} + {molecular[1]}
        </span>{" "}
        <span className="whitespace-nowrap">
          → {molecular[2]} + {molecular[3]}
        </span>
      </p>
      {upTo !== "molecular" && (
        <div className="mt-2 rounded-lg bg-slate-50 px-2 pt-0.5 pb-1.5 ring-1 ring-slate-200">
          <table className="w-full text-[13px]">
            <caption className="pt-1 text-left text-xs font-semibold text-slate-600">Complete ionic equation: split every (aq)</caption>
            <tbody>
              {side("Left side, before", 0)}
              {side("Right side, after", 2)}
            </tbody>
          </table>
          {cross && <p className="mt-1 text-xs text-slate-600">Crossed out: spectators, the same on both sides.</p>}
        </div>
      )}
      {upTo === "net" && (
        <div className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 ring-1 ring-amber-200">
          <p className="text-xs font-semibold text-slate-600">Net ionic equation: what&apos;s left</p>
          <p className="font-semibold text-slate-900">{netText(m)}</p>
        </div>
      )}
    </div>
  );
}
