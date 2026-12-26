"use client";

import { readTrial, type Stage } from "@/lib/labs/gas/gas";
import type { Card, Letter } from "@/lib/labs/gas/steps";
import type { Bench } from "@/lib/labs/guided/engine";
import type { Rows } from "../guided/kit";
import { Table } from "../guided/notebook";

// The pictures on the cards: what's been tried, what goes up and down
// together, and where each number goes in PV = nRT.

export const trialRows = (b: Bench<Stage>, last = Infinity): Rows => ({
  head: ["What you did", "P", "V", "T"],
  rows: b.tried
    .slice(-last)
    .map(readTrial)
    // A number stays on the same line as its unit.
    .map((t) => [t.did, ...[t.P, t.V, t.T].map((x) => x.replaceAll(" ", "\u00a0"))]),
});

export function GasFigure({ card, bench }: { card: Card; bench: Bench<Stage> }) {
  if (!card) return null;
  switch (card.show) {
    case "trials":
      return (
        <div className="mt-2">
          <Table of={trialRows(bench, card.last)} empty="Each change you make is written down here." testId="trials-table" />
        </div>
      );
    case "pair":
      return <Pair held={card.held} pairs={card.pairs} />;
    case "law":
      return <Law card={card} />;
    case "can":
      return <CanPicture />;
  }
}

const INK = "#1f2d3d";
const BLUE = "#0a6ed1";
const RED = "#b3261e";
const SOFT = "#5d6b7a";
const NAME: Record<Letter, string> = { P: "Pressure", V: "Volume", T: "Temperature", n: "Moles" };
const LAW = { TP: "Gay-Lussac's law", TV: "Charles's law", VP: "Boyle's law" } as const;

/** Two things that change, with an arrow each, both ways, and the one that's held still. */
export function Pair({ held, pairs }: { held: Letter; pairs: "TP" | "TV" | "VP" }) {
  const [a, b] = [...pairs] as Letter[];
  const together = pairs !== "VP";
  const arrow = (x: number, y: number, up: boolean) => <path d={up ? `M${x} ${y + 15} V${y - 13} M${x - 7} ${y - 6} L${x} ${y - 14} L${x + 7} ${y - 6}` : `M${x} ${y - 14} V${y + 14} M${x - 7} ${y + 7} L${x} ${y + 15} L${x + 7} ${y + 7}`} stroke={up ? RED : BLUE} strokeWidth={3.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
  const row = (y: number, up: boolean) => {
    const second = together ? up : !up;
    return (
      <g>
        <rect x={6} y={y - 25} width={308} height={50} rx={10} fill="#f4f7fa" />
        {arrow(28, y, up)}
        <text x={44} y={y + 5} fontSize={14.5} fontWeight={700} fill={INK}>
          {NAME[a]}
        </text>
        <path d={`M150 ${y} H172 M166 ${y - 5} L173 ${y} L166 ${y + 5}`} stroke={SOFT} strokeWidth={2} fill="none" />
        {arrow(200, y, second)}
        <text x={216} y={y + 5} fontSize={14.5} fontWeight={700} fill={INK}>
          {NAME[b]}
        </text>
      </g>
    );
  };
  return (
    <svg viewBox="0 0 320 146" className="mt-2 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label={`${LAW[pairs]}. When ${NAME[held].toLowerCase()} stays the same, ${NAME[a].toLowerCase()} and ${NAME[b].toLowerCase()} go in ${together ? "the same direction" : "opposite directions"}.`} data-testid="pair-figure">
      <text x={160} y={14} textAnchor="middle" fontSize={12.5} fontWeight={600} fill={SOFT}>
        {NAME[held]} stays the same ({LAW[pairs]})
      </text>
      {row(50, true)}
      {row(106, false)}
      <text x={160} y={143} textAnchor="middle" fontSize={12} fill={SOFT}>
        {together ? "They go in the same direction: directly proportional." : "They go in opposite directions: inversely proportional."}
      </text>
    </svg>
  );
}

type Spot = { x: number; y: number };
/** What's known at the top, and an arrow from each number to its place in the equation. */
function Law({ card }: { card: Extract<Card, { show: "law" }> }) {
  const { find, given, answer } = card;
  const known = (["P", "V", "n", "T"] as Letter[]).filter((l) => given[l]);
  // Where each letter sits in the fraction.
  const top: string[] = { P: ["n", "R", "T"], V: ["n", "R", "T"], n: ["P", "V"], T: ["P", "V"] }[find];
  const bottom: string[] = { P: ["V"], V: ["P"], n: ["R", "T"], T: ["n", "R"] }[find];
  const chipX = (i: number) => 58 + i * 102;
  const spread = (xs: string[], y: number): Record<string, Spot> => Object.fromEntries(xs.map((l, i) => [l, { x: 188 + (i - (xs.length - 1) / 2) * 74, y }]));
  const spots = { ...spread(top, 118), ...spread(bottom, 156) };
  const shown = (l: string) => (l === "R" ? "0.0821" : (given[l as Letter] ?? "?").replace(/ .*/, ""));
  const spot = (l: string) => {
    const { x, y } = spots[l];
    return (
      <g key={l}>
        <text x={x} y={y} textAnchor="middle" fontSize={15.5} fontWeight={700} fill={l === "R" ? SOFT : INK}>
          {answer ? shown(l) : l}
        </text>
      </g>
    );
  };
  const between = (xs: string[], y: number) => xs.slice(1).map((l, i) => <text key={l} x={(spots[xs[i]].x + spots[l].x) / 2} y={y} textAnchor="middle" fontSize={15} fill={INK}>×</text>);
  return (
    <svg viewBox="0 0 320 190" className="mt-2 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label={`PV equals nRT, solved for ${find}: ${find} equals ${top.join(" ")} over ${bottom.join(" ")}. Given: ${known.map((l) => `${l} is ${given[l]}`).join(", ")}.${answer ? ` The answer is ${answer}.` : ""}`} data-testid="law-figure">
      <defs>
        <marker id="law-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={BLUE} />
        </marker>
      </defs>
      <text x={160} y={13} textAnchor="middle" fontSize={13} fontWeight={700} fill={INK}>
        {answer ? `Example: PV = nRT, solved for ${find}` : `PV = nRT, solved for ${find}`}
      </text>
      {known.map((l, i) => (
        <g key={l}>
          <rect x={chipX(i) - 46} y={24} width={92} height={28} rx={14} fill="#fff4cf" stroke="#d9b13b" />
          <text x={chipX(i)} y={43} textAnchor="middle" fontSize={14} fontWeight={700} fill={INK}>
            {l} = {given[l]}
          </text>
        </g>
      ))}
      {known.map((l, i) => {
        const { x, y } = spots[l];
        const low = y > 130;
        // To the bottom of the fraction it goes around the outside, not across the numbers.
        const side = low ? (chipX(i) < 160 ? 78 : 292) : 0;
        return <path key={l} d={low ? `M${chipX(i)} 54 C${chipX(i)} 90 ${side} 96 ${side} 122 S${side} 151 ${x + (side < x ? -26 : 26)} 151` : `M${chipX(i)} 54 C${chipX(i)} 78 ${x} 76 ${x} 100`} stroke={BLUE} strokeWidth={2} fill="none" markerEnd="url(#law-head)" />;
      })}
      <text x={36} y={138} textAnchor="middle" fontSize={17} fontWeight={700} fill={INK}>
        {find} =
      </text>
      <path d="M88 129 H284" stroke={INK} strokeWidth={2} />
      {top.map(spot)}
      {between(top, 118)}
      {bottom.map(spot)}
      {between(bottom, 156)}
      {answer && (
        <text x={188} y={183} textAnchor="middle" fontSize={16} fontWeight={700} fill="#006b30">
          = {answer}
        </text>
      )}
      {!answer && (
        <text x={188} y={183} textAnchor="middle" fontSize={12.5} fill={SOFT}>
          R = 0.0821
        </text>
      )}
    </svg>
  );
}

function CanPicture() {
  const push = (x1: number, x2: number, y: number, color: string) => <path key={`${x1} ${y}`} d={`M${x1} ${y} H${x2} M${x2 + (x2 > x1 ? -6 : 6)} ${y - 5} L${x2} ${y} L${x2 + (x2 > x1 ? -6 : 6)} ${y + 5}`} stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" />;
  return (
    <svg viewBox="0 0 320 142" className="mt-2 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label="Before: air pushes in at 1 atm and hot vapor pushes out at 1 atm, so the can keeps its shape. After: air still pushes in at 1 atm, but almost nothing pushes out, so the can is crushed." data-testid="can-figure">
      <text x={80} y={14} textAnchor="middle" fontSize={13} fontWeight={700} fill={INK}>
        Before
      </text>
      <text x={240} y={14} textAnchor="middle" fontSize={13} fontWeight={700} fill={INK}>
        After
      </text>
      <rect x={52} y={26} width={56} height={76} rx={5} fill="#e8eef4" stroke={INK} strokeWidth={2} />
      <path d="M222 26 L258 28 L248 46 L255 62 L246 80 L254 102 L226 102 L234 82 L226 62 L234 46 Z" fill="#e8eef4" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      {[44, 64, 84].flatMap((y) => [push(14, 46, y, BLUE), push(146, 114, y, BLUE), push(76, 58, y, RED), push(84, 102, y, RED), push(182, 216, y, BLUE), push(298, 264, y, BLUE)])}
      <text x={80} y={121} textAnchor="middle" fontSize={12} fill={SOFT}>
        The pushes match.
      </text>
      <text x={240} y={121} textAnchor="middle" fontSize={12} fill={SOFT}>
        Only the air pushes.
      </text>
      <text x={160} y={139} textAnchor="middle" fontSize={11.5} fill={SOFT}>
        <tspan fill={BLUE} fontWeight={700}>Blue:</tspan> air outside, 1 atm. <tspan fill={RED} fontWeight={700}>Red:</tspan> vapor inside.
      </text>
    </svg>
  );
}
