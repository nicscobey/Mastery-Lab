"use client";

import { HALOGENS, LEAST_REACTIVE, METALS, MOST_REACTIVE } from "@/lib/reference-sheets/activity-series";
import { alone, elementOf, equationText, ion, lookOf, pairKey, pairOf, react, solutionOf, type ElementId, type PartId, type Reaction, type SolutionId } from "@/lib/labs/metals/chem";
import type { Bench } from "@/lib/labs/guided/engine";
import type { Stage } from "@/lib/labs/metals/stage";
import { sharedOf, type Card } from "@/lib/labs/metals/steps";
import type { Rows } from "../guided/kit";
import { atomColor, ionColor } from "./places";

// The pictures on the cards: the activity series, the results so far, who
// takes whose place, and where an equation's numbers come from.

export function MetalsFigure({ card, bench }: { card: Card; bench: Bench<Stage> }) {
  if (!card) return null;
  switch (card.show) {
    case "series":
      return <Series mark={card.mark} only={card.halogens ? "halogens" : "metals"} />;
    case "grid":
      return <Grid bench={bench} />;
    case "swap":
      return <Swap r={react(...card.pair)} />;
    case "count":
      return <Count r={react(...card.pair)} hide={!!card.hide} />;
  }
}

/** What's been tested, one row each. */
export const testRows = (b: Bench<Stage>): Rows => ({
  head: ["Tested", "What you saw", "Set free"],
  rows: b.tried.map(pairOf).map(([e, s]) => {
    const r = react(e, s);
    return [`${alone(e)} + ${solutionOf(s).formula}`, lookOf(r), r.reacts ? alone(r.other) : "No Rxn"];
  }),
});

/** The same in a word or two, for the room's computer. */
export const screenRows = (b: Bench<Stage>): Rows => ({
  ...testRows(b),
  rows: b.tried.map(pairOf).map(([e, s]) => {
    const r = react(e, s);
    const saw = !r.reacts ? "no change" : r.other === "H" ? "bubbles" : elementOf(e).kind === "halogen" ? lookOf(r).replace("it turns ", "") : `${elementOf(r.other).name} coat`;
    return [`${alone(e)} + ${solutionOf(s).formula}`, saw, r.reacts ? alone(r.other) : "No Rxn"];
  }),
});

const ORDER: ElementId[] = ["Mg", "Ni", "Ag", "Zn", "Cu"];
const SOLUTIONS: SolutionId[] = ["ZnSO4", "CuSO4"];
/** Five metals, two solutions. Not in order of reactivity: that's the question. */
function Grid({ bench: { tried } }: { bench: Bench<Stage> }) {
  const cell = "border border-slate-300 px-2 py-1";
  return (
    <table className="mt-2 w-full border-collapse text-sm" data-testid="grid-table">
      <thead>
        <tr>
          <th className={`${cell} bg-slate-100 text-left text-xs`}>Metal</th>
          {SOLUTIONS.map((s) => (
            <th key={s} className={`${cell} bg-slate-100 text-left text-xs`}>
              in {solutionOf(s).formula}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ORDER.map((e) => (
          <tr key={e}>
            <th scope="row" className={`${cell} bg-slate-50 text-left font-semibold`}>
              {e}
            </th>
            {SOLUTIONS.map((s) => {
              const r = react(e, s);
              if (r.other === e)
                return (
                  <td key={s} className={`${cell} text-xs text-slate-500`}>
                    same metal
                  </td>
                );
              const known = tried.includes(pairKey(e, s));
              return (
                <td key={s} className={`${cell} ${known && r.reacts ? "bg-amber-100 font-semibold text-slate-900" : "text-slate-700"}`}>
                  {known ? (r.reacts ? "reacts" : "No Rxn") : "?"}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The class's activity series, most reactive at the top; the metals in two columns. */
export function Series({ mark = [], only }: { mark?: readonly ElementId[]; only?: "metals" | "halogens" }) {
  const isMarked = (symbol: string) => (mark as readonly string[]).includes(symbol);
  const row = ({ symbol, name }: { symbol: string; name: string }) => (
    <li key={symbol} className={`flex gap-1.5 border-b border-slate-200 px-1.5 py-[3px] last:border-0 ${isMarked(symbol) ? "bg-amber-200 font-semibold text-slate-900" : symbol === "H" ? "bg-slate-100 text-slate-700" : "text-slate-700"}`}>
      <span className="w-5 font-bold text-slate-900">{symbol}</span>
      {name.toLowerCase()}
    </li>
  );
  const half = 12;
  const column = "flex-1 overflow-hidden rounded-md text-xs ring-1 ring-slate-300";
  const [top, bottom] = [`▲ ${MOST_REACTIVE.toLowerCase()}`, `▼ ${LEAST_REACTIVE.toLowerCase()}`];
  return (
    <div className="mt-2 space-y-2" data-testid="activity-series">
      {only !== "halogens" && (
        <div>
          <p className="text-xs font-semibold text-slate-600">Metals, and hydrogen</p>
          <div className="mt-1 flex items-start gap-2">
            <div className="flex-1">
              <p className="text-xs text-slate-600">{top}</p>
              <ol className={column}>{METALS.slice(0, half).map(row)}</ol>
              <p className="text-right text-xs text-slate-600">goes on at the right ↗</p>
            </div>
            <div className="flex-1">
              <p className="text-xs text-slate-600">
                below {METALS[half - 1].symbol}:
              </p>
              <ol className={column} start={half + 1}>
                {METALS.slice(half).map(row)}
              </ol>
              <p className="text-xs text-slate-600">{bottom}</p>
            </div>
          </div>
        </div>
      )}
      {only !== "metals" && (
        <div className="max-w-48">
          <p className="text-xs font-semibold text-slate-600">Halogens</p>
          <p className="text-xs text-slate-600">{top}</p>
          <ol className={column}>{HALOGENS.map(row)}</ol>
          <p className="text-xs text-slate-600">{bottom}</p>
        </div>
      )}
      <p className="text-xs text-slate-600">Each one replaces any below it, and none above it.</p>
    </div>
  );
}

export const INK = "#1f2d3d";
export const ARROW = "#0a6ed1";
export const SOFT = "#5d6b7a";
export function Head({ id }: { id: string }) {
  return (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" fill={ARROW} />
      </marker>
    </defs>
  );
}
export function Chip({ id, x, y, atom = false }: { id: PartId; x: number; y: number; atom?: boolean }) {
  return (
    <g>
      <rect x={x - 30} y={y} width={60} height={30} rx={15} fill={atom ? atomColor(id as ElementId) : ionColor(id)} stroke={atom ? "#5d6b7a" : "none"} />
      <text x={x} y={y + 21} textAnchor="middle" fontSize={15.5} fontWeight={700} fill={atom ? INK : "#fff"}>
        {atom ? alone(id as ElementId) : ion(id)}
      </text>
    </g>
  );
}

/** The element by itself takes the other metal's place; the other is left by itself. */
function Swap({ r }: { r: Reaction }) {
  const { element, other, solution, made } = r;
  const stays = solution.anion;
  return (
    <svg viewBox="0 -20 320 234" className="mt-1 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label={`${element} takes the place of ${other}. ${ion(element)} goes with ${ion(stays)} to make ${made.formula}, and ${alone(other)} is left by itself.`} data-testid="swap-figure">
      <Head id="replace-head" />
      <text x={160} y={-7} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={SOFT}>
        Example: {elementOf(element).name} takes {elementOf(other).name}&apos;s place
      </text>
      <text x={52} y={18} textAnchor="middle" fontSize={16} fontWeight={700} fill={INK}>
        {alone(element)}
      </text>
      <text x={116} y={52} textAnchor="middle" fontSize={20} fontWeight={700} fill={INK}>
        +
      </text>
      <text x={228} y={18} textAnchor="middle" fontSize={16} fontWeight={700} fill={INK}>
        {solution.formula}
      </text>
      <Chip id={element} x={52} y={30} atom />
      <Chip id={other} x={194} y={30} />
      <Chip id={stays} x={262} y={30} />
      <g stroke={ARROW} strokeWidth={2.2} fill="none">
        <path d="M60 64 C76 98 170 92 190 126" markerEnd="url(#replace-head)" />
        <path d="M188 64 C172 98 78 92 58 126" markerEnd="url(#replace-head)" />
        <path d="M262 64 V126" markerEnd="url(#replace-head)" />
      </g>
      <Chip id={other} x={52} y={132} atom />
      <Chip id={element} x={194} y={132} />
      <Chip id={stays} x={262} y={132} />
      <text x={116} y={154} textAnchor="middle" fontSize={20} fontWeight={700} fill={INK}>
        +
      </text>
      <text x={52} y={186} textAnchor="middle" fontSize={18} fontWeight={700} fill={INK}>
        {alone(other)}
      </text>
      <text x={228} y={186} textAnchor="middle" fontSize={18} fontWeight={700} fill={INK}>
        {made.formula}
      </text>
      <text x={160} y={208} textAnchor="middle" fontSize={11.5} fill={SOFT}>
        The {elementOf(element).kind === "halogen" ? "new halogen" : "new metal"} becomes an ion. The old one is left by itself.
      </text>
    </svg>
  );
}

/** What's in both compounds, counted on each side, with an arrow from each count to its coefficient. `hide`: the counts are the question too. */
function Count({ r, hide }: { r: Reaction; hide: boolean }) {
  const s = sharedOf(r);
  const n = (x: number) => (hide ? "?" : String(x));
  const side = (x: number, formula: string, count: number, each: number) => (
    <g>
      <rect x={x - 48} y={8} width={96} height={30} rx={8} fill="#f1f5f9" stroke="#94a3b8" />
      <text x={x} y={29} textAnchor="middle" fontSize={15.5} fontWeight={700} fill={INK}>
        {hide && formula === r.made.formula ? "?" : formula}
      </text>
      <text x={x} y={56} textAnchor="middle" fontSize={12.5} fill={INK}>
        {hide && formula === r.made.formula ? `count its ${s.name}` : `each has ${each} ${s.name}`}
      </text>
      <text x={x} y={80} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK}>
        <tspan fill={ARROW}>{n(count)}</tspan> × {hide && formula === r.made.formula ? "?" : each} = {n(s.total)} {s.name}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 320 152" className="mt-2 w-full max-sm:mx-auto max-sm:max-w-80" role="img" aria-label={`Count ${s.name}. Each ${r.solution.formula} has ${s.left}.${hide ? "" : ` Each ${r.made.formula} has ${s.right}. ${r.n[1]} and ${r.n[2]} of them have ${s.total} ${s.name} on each side.`}`} data-testid="count-figure">
      <Head id="count-head" />
      {side(76, r.solution.formula, r.n[1], s.left)}
      {side(244, r.made.formula, r.n[2], s.right)}
      <text x={160} y={64} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={SOFT}>
        same
      </text>
      <g stroke={ARROW} strokeWidth={2.2} fill="none">
        <path d="M42 88 C44 104 60 108 65 122" markerEnd="url(#count-head)" />
        <path d="M208 88 C206 104 184 108 179 122" markerEnd="url(#count-head)" />
      </g>
      <g fontSize={13.5} fontWeight={700} fill={INK}>
        <text x={54} y={142} textAnchor="end">
          ? {alone(r.element)} +
        </text>
        <text x={60} y={142}>
          <tspan fill={ARROW}>?</tspan> {r.solution.formula}
        </text>
        <text x={156} y={142} textAnchor="middle">
          →
        </text>
        <text x={174} y={142}>
          <tspan fill={ARROW}>?</tspan> {hide ? "?" : r.made.formula}
        </text>
        <text x={hide ? 204 : 258} y={142}>
          + ? {alone(r.other)}
        </text>
      </g>
    </svg>
  );
}

/** An equation you've finished, with its count. */
export function Finished({ pair }: { pair: readonly [ElementId, SolutionId] }) {
  const r = react(...pair);
  const [left, right] = equationText(r).split(" → ");
  const atoms = (id: ElementId, n: number) => `${id}: ${n * (elementOf(id).diatomic ? 2 : 1)}`;
  const s = sharedOf(r);
  return (
    <div className="border-b border-slate-200 pb-3 text-sm last:border-0">
      <p className="font-semibold text-slate-900">
        <span className="whitespace-nowrap">{left}</span> <span className="whitespace-nowrap">→ {right}</span>
      </p>
      <p className="mt-0.5 text-slate-700">
        On each side, {atoms(r.element, r.n[0])}, {atoms(r.other, r.n[3])}, {s.name}: {s.total}.
      </p>
    </div>
  );
}
