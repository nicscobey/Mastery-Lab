"use client";

import { chargeText, sub } from "@/lib/labs/ions/chem";
import { alone, symbolOf } from "@/lib/labs/metals/chem";
import { centerState, electronsText, halfText, ionicText, oxyanion, oxygenTotal, redoxOf, signed, type Half, type OxyanionId, type Pair } from "@/lib/labs/redox/chem";
import type { Card } from "@/lib/labs/redox/steps";
import { ARROW, DOWN, EDGE, INK, PANEL, PAPER, SOFT, UP } from "../guided/ink";
import { Chip, Head } from "../metals/figures";

// The pictures on the redox lab's cards: who loses and gains electrons, the
// rules, oxidation states over an equation, and half-reactions being added.
// An arrow goes from each number to where it's used next.

/** Oxidation is warm and reduction cool, everywhere; the words are always there too. */
const colorOf = (h: Half) => (h.kind === "oxidation" ? UP : DOWN);
const E = "#ffd54a";

export function RedoxFigure({ card }: { card: Card }) {
  if (!card) return null;
  switch (card.show) {
    case "trade":
      return <Trade pair={card.pair} />;
    case "rules":
      return <Rules />;
    case "solve":
      return <Solve id={card.ion} />;
    case "states":
      return <States pair={card.pair} hide={!!card.hide} />;
    case "agents":
      return <Agents pair={card.pair} />;
    case "halves":
      return <Halves pair={card.pair} />;
    case "join":
      return <Join pair={card.pair} hide={!!card.hide} />;
  }
}
const svg = "mt-2 w-full max-sm:mx-auto max-sm:max-w-80";
const T = ({ x, y, size = 13, bold = false, fill = INK, anchor = "middle", children }: { x: number; y: number; size?: number; bold?: boolean; fill?: string; anchor?: "start" | "middle" | "end"; children: React.ReactNode }) => (
  <text x={x} y={y} textAnchor={anchor} fontSize={size} fontWeight={bold ? 700 : 500} fill={fill}>
    {children}
  </text>
);
const Electron = ({ x, y }: { x: number; y: number }) => (
  <g>
    <circle cx={x} cy={y} r={8.5} fill={E} stroke="#a37b00" strokeWidth={0.8} />
    <T x={x} y={y + 3.8} size={10.5} bold fill="#1f2d3d">
      e⁻
    </T>
  </g>
);

/** The electrons leave one and go to the other: LEO, then GER. */
function Trade({ pair }: { pair: Pair }) {
  const { ox, red } = redoxOf(pair);
  const dots = Array.from({ length: ox.electrons }, (_, i) => i);
  const row = (h: Half, y: number) => (
    <g>
      <Chip id={h.id} x={46} y={y} atom={h.charges[0] === 0} />
      <path d={`M82 ${y + 15} H206`} stroke={SOFT} strokeWidth={2} markerEnd="url(#trade-soft)" />
      <Chip id={h.id} x={244} y={y} atom={h.charges[1] === 0} />
      <T x={160} y={y + (h.kind === "oxidation" ? -10 : 52)} bold fill={colorOf(h)}>
        {h.kind === "oxidation" ? "LEO: Lose Electrons, Oxidation" : "GER: Gain Electrons, Reduction"}
      </T>
    </g>
  );
  return (
    <svg viewBox="0 0 320 166" className={svg} role="img" aria-label={`LEO: ${ox.from} loses ${electronsText(ox.electrons)} and becomes ${ox.to}. GER: ${red.from} gains them and becomes ${red.to}.`} data-testid="trade-figure">
      <Head id="trade-head" />
      <defs>
        <marker id="trade-soft" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0 L10 5 L0 10 z" fill={SOFT} />
        </marker>
      </defs>
      {row(ox, 24)}
      {row(red, 104)}
      <path d="M140 42 V114" stroke={ARROW} strokeWidth={2.2} markerEnd="url(#trade-head)" />
      {dots.map((i) => (
        <Electron key={i} x={160 + i * 20} y={76} />
      ))}
      <T x={204} y={80} size={11.5} fill={SOFT} anchor="start">
        cross over
      </T>
    </svg>
  );
}

const RULES: [string, string][] = [
  ["An element by itself", "0 (Zn, H₂)"],
  ["An ion made of one atom", "its charge (Zn²⁺ is +2)"],
  ["In compounds: group 1, group 2", "+1, +2"],
  ["In compounds: F", "−1"],
  ["In compounds: H", "usually +1"],
  ["In compounds: O", "usually −2"],
  ["All of them together", "add up to the total charge"],
];
export function Rules() {
  return (
    <table className="mt-2 w-full border-collapse text-sm" data-testid="rules-table">
      <tbody>
        {RULES.map(([what, state], i) => (
          <tr key={what} className="border-b border-slate-200 last:border-0">
            <td className="w-5 py-1 pr-1 align-top text-xs font-semibold text-slate-600">{i + 1}</td>
            <th scope="row" className="py-1 pr-2 text-left align-top font-medium text-slate-800">
              {what}
            </th>
            <td className="py-1 align-top font-semibold text-slate-900">{state}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** x + 3 × (−2) = −1, with an arrow from each part of the formula to its number. */
function Solve({ id }: { id: OxyanionId }) {
  const o = oxyanion(id);
  const all = oxygenTotal(o);
  return (
    <svg viewBox="0 0 320 178" className={svg} role="img" aria-label={`Example, ${o.name}. x plus ${o.oxygens} times −2 equals ${signed(o.charge)}. x equals ${signed(centerState(o))}.`} data-testid="solve-figure">
      <Head id="solve-head" />
      <T x={8} y={30} size={11.5} fill={SOFT} anchor="start">
        Example:
      </T>
      <T x={136} y={34} size={24} bold>
        {o.symbol}
      </T>
      <T x={164} y={34} size={24} bold>
        O{sub(o.oxygens)}
      </T>
      <T x={188} y={28} size={24} bold>
        {chargeText(o.charge)}
      </T>
      <g stroke={ARROW} strokeWidth={2} fill="none">
        <path d="M130 42 C122 58 82 56 78 74" markerEnd="url(#solve-head)" />
        <path d="M166 42 V74" markerEnd="url(#solve-head)" />
        <path d="M192 34 C214 40 246 50 250 74" markerEnd="url(#solve-head)" />
      </g>
      <T x={76} y={94} size={17} bold fill={ARROW}>
        x
      </T>
      <T x={104} y={94} size={17} bold>
        +
      </T>
      <T x={166} y={94} size={17} bold>
        {o.oxygens} × (−2)
      </T>
      <T x={222} y={94} size={17} bold>
        =
      </T>
      <T x={252} y={94} size={17} bold>
        {signed(o.charge)}
      </T>
      <path d="M166 101 V116" stroke={ARROW} strokeWidth={2} markerEnd="url(#solve-head)" />
      <T x={76} y={134} size={17} bold fill={ARROW}>
        x
      </T>
      <T x={104} y={134} size={17} bold>
        +
      </T>
      <T x={166} y={134} size={17} bold>
        ({signed(all)})
      </T>
      <T x={222} y={134} size={17} bold>
        =
      </T>
      <T x={252} y={134} size={17} bold>
        {signed(o.charge)}
      </T>
      <T x={160} y={168} size={17} bold>
        <tspan fill={ARROW}>x</tspan> = {signed(centerState(o))}, so {o.symbol} is {signed(centerState(o))}
      </T>
    </svg>
  );
}

const inside = (symbol: string, n: number) => (n > 1 && symbol.length > 2 ? `(${symbol})${sub(n)}` : symbol + sub(n));
/** The equation with an oxidation state over each part, and each element's change below it. Metals only. */
export function States({ pair, hide = false }: { pair: Pair; hide?: boolean }) {
  const { r, ox, red, same } = redoxOf(pair);
  const wide = r.made.anions > 1;
  // Where each part of the equation stands.
  const x = wide ? { a: 18, plus: 36, b: 66, bx: 104, to: 140, c: 168, cx: 208, plus2: 248, d: 284 } : { a: 26, plus: 52, b: 82, bx: 118, to: 154, c: 188, cx: 224, plus2: 256, d: 288 };
  const n = (k: number) => (k > 1 ? `${k} ` : "");
  const part = (at: number, text: string, state: string, color: string) => (
    <g>
      <T x={at} y={58} size={14} bold fill={color}>
        {state}
      </T>
      <path d={`M${at} 63 V71`} stroke={color} strokeWidth={1.4} />
      <T x={at} y={86} size={15} bold>
        {text}
      </T>
    </g>
  );
  const change = (h: Half, from: number, to: number, y: number) => {
    const c = colorOf(h);
    const above = h.kind === "oxidation";
    const mid = Math.max(104, Math.min(216, (from + to) / 2));
    return (
      <g>
        <path d={`M${from} ${above ? 44 : 93} V${y} H${to} V${above ? 43 : 95}`} fill="none" stroke={c} strokeWidth={2} markerEnd={`url(#states-${h.kind})`} />
        <rect x={mid - 101} y={y - 10} width={202} height={20} rx={10} fill={PAPER} stroke={c} />
        <T x={mid} y={y + 4.5} size={12} bold fill={c}>
          {symbolOf(h.id)}: {signed(h.states[0])} to {signed(h.states[1])}
          {hide ? ". What happened?" : h.kind === "oxidation" ? ", goes up: oxidized" : ", goes down: reduced"}
        </T>
      </g>
    );
  };
  return (
    <svg viewBox="0 0 320 146" className={svg} role="img" aria-label={`${symbolOf(ox.id)} goes from ${signed(ox.states[0])} to ${signed(ox.states[1])}. ${symbolOf(red.id)} goes from ${signed(red.states[0])} to ${signed(red.states[1])}. ${same} is the same on both sides.`} data-testid="states-figure">
      <defs>
        {[ox, red].map((h) => (
          <marker key={h.kind} id={`states-${h.kind}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" fill={colorOf(h)} />
          </marker>
        ))}
      </defs>
      {part(x.a, n(r.n[0]) + alone(r.element), signed(ox.states[0]), UP)}
      {part(x.b, n(r.n[1]) + symbolOf(r.solution.cation), signed(red.states[0]), DOWN)}
      {part(x.c, n(r.n[2]) + symbolOf(r.made.cation), signed(ox.states[1]), UP)}
      {part(x.d, n(r.n[3]) + alone(r.other), signed(red.states[1]), DOWN)}
      {[x.bx, x.cx].map((at, i) => (
        <g key={at}>
          <T x={at} y={86} size={15} bold fill={SOFT}>
            {i ? inside(symbolOf(r.made.anion), r.made.anions) : inside(symbolOf(r.solution.anion), r.solution.anions)}
          </T>
          <T x={at} y={58} size={11} fill={SOFT}>
            same
          </T>
        </g>
      ))}
      {[x.plus, x.plus2].map((at) => (
        <T key={at} x={at} y={86} size={14} bold>
          +
        </T>
      ))}
      <T x={x.to} y={86} size={14} bold>
        →
      </T>
      {change(ox, x.a, x.c, 14)}
      {change(red, x.b, x.d, 116)}
      <T x={160} y={142} size={11.5} fill={SOFT}>
        {same} is the same before and after: no change
      </T>
    </svg>
  );
}

/** Two boxes, and the electrons going from one to the other. */
function Agents({ pair }: { pair: Pair }) {
  const { ox, red } = redoxOf(pair);
  const box = (h: Half, x: number, lines: [string, string, string]) => (
    <g>
      <rect x={x - 62} y={6} width={124} height={118} rx={12} fill={PANEL} stroke={colorOf(h)} strokeWidth={1.6} />
      <Chip id={h.id} x={x} y={16} atom={h.charges[0] === 0} />
      <T x={x} y={66} size={12}>
        {lines[0]}
      </T>
      <T x={x} y={84} size={12}>
        {lines[1]}
      </T>
      <T x={x} y={110} size={13} bold fill={colorOf(h)}>
        {lines[2]}
      </T>
    </g>
  );
  return (
    <svg viewBox="0 0 320 134" className={svg} role="img" aria-label={`Example: ${ox.from} gives electrons away and is oxidized, so it's the reducing agent. ${red.from} takes them and is reduced, so it's the oxidizing agent.`} data-testid="agents-figure">
      <Head id="agents-head" />
      {box(ox, 66, ["gives electrons", "it's oxidized", "reducing agent"])}
      {box(red, 254, ["takes electrons", "it's reduced", "oxidizing agent"])}
      <path d="M132 32 H186" stroke={ARROW} strokeWidth={2.2} markerEnd="url(#agents-head)" />
      <Electron x={150} y={18} />
      <Electron x={168} y={18} />
    </svg>
  );
}

/** Each half-reaction, and the charge on each side of it. */
function Halves({ pair }: { pair: Pair }) {
  const { ox, red } = redoxOf(pair);
  const row = (h: Half, y: number) => {
    const isOx = h.kind === "oxidation";
    const [left, right] = halfText(h).split(" → ");
    const [a, b] = [h.n[0] * h.charges[0], h.n[1] * h.charges[1]];
    const sum = (charge: number) => `${signed(charge)} and −${h.electrons} make ${signed(charge - h.electrons)}`;
    return (
      <g>
        <T x={8} y={y} size={12} bold fill={colorOf(h)} anchor="start">
          {isOx ? "Oxidation: electrons on the product side" : "Reduction: electrons on the reactant side"}
        </T>
        <T x={isOx ? 84 : 92} y={y + 26} size={18} bold>
          {left}
        </T>
        <T x={160} y={y + 26} size={18} bold>
          →
        </T>
        <T x={isOx ? 234 : 236} y={y + 26} size={18} bold>
          {right}
        </T>
        <T x={isOx ? 84 : 92} y={y + 45} size={11.5} fill={SOFT}>
          {isOx ? `charge ${signed(a)}` : sum(a)}
        </T>
        <T x={isOx ? 234 : 236} y={y + 45} size={11.5} fill={SOFT}>
          {isOx ? sum(b) : `charge ${signed(b)}`}
        </T>
      </g>
    );
  };
  return (
    <svg viewBox="0 0 320 136" className={svg} role="img" aria-label={`Example. Oxidation: ${halfText(ox)}. Reduction: ${halfText(red)}. The charge is the same on both sides of each.`} data-testid="halves-figure">
      {row(ox, 16)}
      <path d="M8 70 H312" stroke={EDGE} />
      {row(red, 88)}
    </svg>
  );
}

/** Both half-reactions, what each is multiplied by, and the equation they add up to. */
export function Join({ pair, hide = false }: { pair: Pair; hide?: boolean }) {
  const x = redoxOf(pair);
  const by = (k: number) => (hide ? "?" : String(k));
  const row = (h: Half, k: number, y: number) => (
    <g>
      <text x={8} y={y} fontSize={15} fontWeight={700} fill={INK}>
        <tspan fill={ARROW}>{by(k)}</tspan> × ({halfText(h)})
      </text>
      <T x={312} y={y} size={13} bold anchor="end" fill={colorOf(h)}>
        {hide ? "? e⁻" : `${x.electrons} e⁻`} {h.kind === "oxidation" ? "lost" : "gained"}
      </T>
    </g>
  );
  // Slots for the sum, so an arrow from each multiplier can land on its own number.
  const slots = [30, 104, 184, 262];
  const n = (i: number) => (hide ? "?" : x.n[i] === 1 ? "" : String(x.n[i]));
  return (
    <svg viewBox="0 0 320 134" className={svg} role="img" aria-label={`${hide ? "" : `${x.by[0]} times `}${halfText(x.ox)}, and ${hide ? "" : `${x.by[1]} times `}${halfText(x.red)}.${hide ? "" : ` Added: ${ionicText(x)}.`}`} data-testid="join-figure">
      <Head id="join-head" />
      {row(x.ox, x.by[0], 20)}
      {row(x.red, x.by[1], 46)}
      <T x={312} y={66} size={11.5} fill={SOFT} anchor="end">
        same number, so they cancel
      </T>
      <path d="M8 74 H312" stroke={INK} strokeWidth={1.4} />
      <g stroke={ARROW} strokeWidth={2} fill="none">
        <path d="M5 24 C-1 56 4 84 15 100" markerEnd="url(#join-head)" />
        <path d="M14 51 C22 78 80 78 88 100" markerEnd="url(#join-head)" />
      </g>
      {x.parts.map((p, i) => (
        <text key={i} x={slots[i]} y={118} textAnchor="middle" fontSize={16} fontWeight={700} fill={INK}>
          <tspan fill={ARROW}>{n(i)}</tspan> {p}
        </text>
      ))}
      {[66, 224].map((at) => (
        <T key={at} x={at} y={118} size={16} bold>
          +
        </T>
      ))}
      <T x={146} y={118} size={16} bold>
        →
      </T>
    </svg>
  );
}

// ---------------------------------------------------------------- the notebook

/** A finished example: both halves, and what they add up to. */
export function FinishedHalves({ pair, whole }: { pair: Pair; whole: boolean }) {
  const x = redoxOf(pair);
  const row = (label: string, text: string) => (
    <p className="flex gap-2">
      <span className="w-20 shrink-0 text-slate-600">{label}</span>
      <span className="font-semibold whitespace-nowrap text-slate-900">{text}</span>
    </p>
  );
  return (
    <div className="space-y-0.5 border-b border-slate-200 pb-3 text-sm last:border-0">
      {row("Oxidation", halfText(x.ox))}
      {row("Reduction", halfText(x.red))}
      {whole && row("Together", ionicText(x))}
      {whole && <p className="text-xs text-slate-600">{`Electrons lost and gained: ${x.electrons}. Charge on each side: ${signed(x.charge)}. Spectator ion: ${x.same}.`}</p>}
    </div>
  );
}
