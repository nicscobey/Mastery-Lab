"use client";

import type { Bench } from "@/lib/labs/guided/engine";
import { checkText, equationText, order, pieceText, solve, tally, type EqId } from "@/lib/labs/balancing/chem";
import { nameOf, type Stage } from "@/lib/labs/balancing/stage";
import type { Card } from "@/lib/labs/balancing/steps";
import { ARROW as BLUE, INK, PANEL, UP as RUST } from "../guided/ink";
import type { Rows } from "../guided/kit";

// The pictures on the cards: the counts as in the notes, the four steps, and
// what each number in a formula means.

export function BalanceFigure({ card, bench }: { card: Card; bench: Bench<Stage> }) {
  if (!card) return null;
  switch (card.show) {
    case "counts":
      return <Counts stage={bench.stage} />;
    case "steps":
      return <FourSteps at={card.at} />;
    case "numbers":
      return <Numbers />;
    case "names":
      return <Names />;
    case "groups":
      return <Groups />;
  }
}

/** The notes' own table. */
function Counts({ stage: { eq, n } }: { stage: Stage }) {
  const rows = tally(eq, n);
  const cell = "border border-slate-300 px-2 py-1.5";
  return (
    <table className="mt-2 w-full border-collapse text-sm" data-testid="counts-table">
      <caption className="pb-1 text-left text-xs font-semibold text-slate-600">Atoms on each side</caption>
      <thead>
        <tr>
          {["", "Reactants", "Products", "Match?"].map((h) => (
            <th key={h} className={`${cell} bg-slate-100 text-left text-xs font-semibold`}>
              {h || "Atom"}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {order(eq).map((p) => {
          const t = rows.find((x) => x.piece === p)!;
          const ok = t.left === t.right;
          return (
            <tr key={p} className={ok ? "bg-green-50" : "bg-amber-50"}>
              <th scope="row" className={`${cell} text-left font-bold`}>
                {pieceText(p)}
              </th>
              <td className={`${cell} text-base font-semibold`}>{t.left}</td>
              <td className={`${cell} text-base font-semibold`}>{t.right}</td>
              <td className={`${cell} font-semibold ${ok ? "text-[#006b30]" : "text-amber-900"}`}>{ok ? "✓ yes" : `${t.left} ≠ ${t.right}`}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const STEPS = [
  ["Count", "the atoms of each element on each side."],
  ["Choose where to start:", "the element in the fewest substances. Save H, O and anything by itself for last. Count a group like NO₃ as one piece if it stays together."],
  ["Change one coefficient", "at a time, never a subscript. Then count again."],
  ["Check", "every atom. Use the smallest whole numbers."],
] as const;
export function FourSteps({ at }: { at?: number }) {
  return (
    <ol className="mt-2 space-y-1.5 text-sm" data-testid="four-steps">
      {STEPS.map(([what, more], i) => (
        <li key={what} className={`flex gap-2 rounded-lg px-2 py-1.5 ${at === i + 1 ? "bg-amber-100" : "bg-slate-50"}`}>
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
          <span className="text-slate-700">
            <span className="font-semibold text-slate-900">{what}</span> {more}
          </span>
        </li>
      ))}
    </ol>
  );
}

const Ball = ({ x, y, r, c, t, dark = false }: { x: number; y: number; r: number; c: string; t: string; dark?: boolean }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill={c} stroke="#51606e" strokeWidth={1} />
    <text x={x} y={y + r * 0.36} textAnchor="middle" fontSize={r * 1.05} fontWeight={700} fill={dark ? "#fff" : "#1f2d3d"}>
      {t}
    </text>
  </g>
);
const Water = ({ x, y }: { x: number; y: number }) => (
  <g>
    <Ball x={x - 15} y={y + 10} r={9} c="#f3f5f7" t="H" />
    <Ball x={x + 15} y={y + 10} r={9} c="#f3f5f7" t="H" />
    <Ball x={x} y={y} r={13} c="#d23a30" t="O" dark />
  </g>
);

/** 3 H₂O, taken apart. */
function Numbers() {
  return (
    <svg viewBox="0 0 320 178" className="mt-1 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label="In 3 H₂O, the coefficient 3 means three water molecules. The subscript 2 means two H atoms in each one. 3 times 2 is 6 H atoms." data-testid="numbers-figure">
      <text x={160} y={56} textAnchor="middle" fontSize={42} fontWeight={700} fill={INK}>
        <tspan fill={BLUE}>3</tspan> H<tspan fill={RUST} fontSize={26} dy={9}>2</tspan>
        <tspan dy={-9}>O</tspan>
      </text>
      <text x={8} y={30} fontSize={12.5} fontWeight={700} fill={BLUE}>
        coefficient
      </text>
      <text x={8} y={46} fontSize={12} fill={INK}>
        3 molecules
      </text>
      <text x={312} y={30} textAnchor="end" fontSize={12.5} fontWeight={700} fill={RUST}>
        subscript
      </text>
      <text x={312} y={46} textAnchor="end" fontSize={12} fill={INK}>
        2 H in each
      </text>
      {[90, 160, 230].map((x) => (
        <Water key={x} x={x} y={92} />
      ))}
      <text x={160} y={142} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK}>
        H atoms: <tspan fill={BLUE}>3</tspan> × <tspan fill={RUST}>2</tspan> = 6
      </text>
      <text x={160} y={166} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK}>
        O atoms: <tspan fill={BLUE}>3</tspan> × 1 = 3
      </text>
    </svg>
  );
}

function Names() {
  return (
    <svg viewBox="0 0 320 112" className="mt-1 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label="H₂O is water: one O and two H. H₂O₂ is hydrogen peroxide: two O and two H. They are different substances." data-testid="names-figure">
      <Water x={80} y={30} />
      <Ball x={208} y={18} r={9} c="#f3f5f7" t="H" />
      <Ball x={272} y={50} r={9} c="#f3f5f7" t="H" />
      <Ball x={229} y={33} r={13} c="#d23a30" t="O" dark />
      <Ball x={252} y={35} r={13} c="#d23a30" t="O" dark />
      <text x={160} y={42} textAnchor="middle" fontSize={24} fontWeight={700} fill={INK}>
        ≠
      </text>
      {[
        [80, "H₂O", "water"],
        [240, "H₂O₂", "hydrogen peroxide"],
      ].map(([x, f, name]) => (
        <g key={f}>
          <text x={x} y={82} textAnchor="middle" fontSize={17} fontWeight={700} fill={INK}>
            {f}
          </text>
          <text x={x} y={101} textAnchor="middle" fontSize={13} fill={INK}>
            {name}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Ca(NO₃)₂, taken apart. */
function Groups() {
  return (
    <svg viewBox="0 0 320 152" className="mt-1 w-full max-sm:mx-auto max-sm:max-w-72" role="img" aria-label="Ca(NO₃)₂ is one Ca and two whole NO₃ groups. N: 2 times 1 is 2. O: 2 times 3 is 6." data-testid="groups-figure">
      <text x={160} y={32} textAnchor="middle" fontSize={28} fontWeight={700} fill={INK}>
        Ca(NO<tspan fontSize={18} dy={6}>3</tspan>
        <tspan dy={-6}>)</tspan>
        <tspan fill={RUST} fontSize={18} dy={6}>2</tspan>
      </text>
      <Ball x={58} y={68} r={19} c="#7ec8a0" t="Ca" />
      {[150, 244].map((x) => (
        <g key={x}>
          <rect x={x - 42} y={46} width={84} height={44} rx={22} fill={PANEL} stroke="#5b8def" />
          <Ball x={x - 24} y={68} r={12} c="#3f6fe0" t="N" dark />
          {[0, 1, 2].map((k) => (
            <Ball key={k} x={x + 1 + k * 13} y={k === 1 ? 62 : 74} r={9} c="#d23a30" t="O" dark />
          ))}
        </g>
      ))}
      <text x={160} y={117} textAnchor="middle" fontSize={14.5} fontWeight={700} fill={INK}>
        N atoms: <tspan fill={RUST}>2</tspan> groups × 1 = 2
      </text>
      <text x={160} y={140} textAnchor="middle" fontSize={14.5} fontWeight={700} fill={INK}>
        O atoms: <tspan fill={RUST}>2</tspan> groups × 3 = 6
      </text>
    </svg>
  );
}

// ---------------------------------------------------------------- the notebook

const ON_CARDS: Record<string, EqId> = { "order-card": "propyne", "order-again": "cyclohexane", "double-card": "ethane", "odd-card": "chlorate", "odd-again": "phosphorus", "group-again": "barium" };
/** Every equation balanced so far, in the order they were done. */
export function balancedIn(b: Bench<Stage>): EqId[] {
  const cards = Object.entries(ON_CARDS).flatMap(([step, eq]) => (b.answers[step]?.equation?.right ? [eq] : []));
  return [...new Set([...(b.tried as EqId[]), ...cards])];
}
export const screenRows = (b: Bench<Stage>): Rows => ({ head: ["Reaction", "Balanced equation"], rows: balancedIn(b).map((id) => [nameOf(id), equationText(id, solve(id))]) });
export function Finished({ id }: { id: EqId }) {
  const [left, right] = equationText(id, solve(id)).split(" → ");
  return (
    <div className="border-b border-slate-200 pb-3 text-sm last:border-0">
      <p className="text-xs font-semibold text-slate-600">{nameOf(id)}</p>
      <p className="font-semibold text-slate-900">
        <span className="whitespace-nowrap">{left}</span> <span className="whitespace-nowrap">→ {right}</span>
      </p>
      <p className="mt-0.5 text-slate-700">{checkText(id)}</p>
    </div>
  );
}
