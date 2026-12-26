"use client";

import { EDGE, GOOD, INK } from "../guided/ink";
import { amountIn, bottomOf, cancel, nameOf, topOf, unitLeft, unitText, type Chain, type Factor, type Unit } from "@/lib/labs/mole-conversions/chain";
import { ATOMIC_MASS, capital, formulaOf, mass3, molarMass, partMass, type Formula, type Substance } from "@/lib/labs/mole-conversions/substances";

// A conversion as it's written on paper, with the units that cancel crossed
// out, and orange arrows from a number to where it's used next. And a molar
// mass, added up from its formula with the same arrows.

const ORANGE = "#e08a00";
/** A subscript, and the number it becomes. */
const COUNT = "var(--fig-count, #7c3aed)";

function Quantity({ amount, unit, crossed, strong = false }: { amount: string; unit: string; crossed: boolean; strong?: boolean }) {
  return (
    <span className={`whitespace-nowrap ${strong ? "font-bold" : "font-semibold"}`}>
      {amount}{" "}
      {crossed ? (
        <s className="bg-[linear-gradient(to_top_right,transparent_calc(50%-1.25px),#dc2626_calc(50%-1.25px),#dc2626_calc(50%+1.25px),transparent_calc(50%+1.25px))] px-0.5 text-slate-700 no-underline" data-testid="crossed">
          {unit}
        </s>
      ) : (
        <span className="text-brand-700">{unit}</span>
      )}
    </span>
  );
}

export function Fraction({ f, of, crossed }: { f: Factor; of: Substance; crossed?: { top: boolean; bottom: boolean } }) {
  const side = (u: Unit, x: boolean) => <Quantity amount={amountIn(f, u, of)} unit={unitText(u, of)} crossed={x} />;
  return (
    <span className="inline-flex flex-col items-center align-middle leading-tight">
      <span className="px-1 pb-0.5">{side(topOf(f), crossed?.top ?? false)}</span>
      <span className="w-full border-t-2 border-slate-800 px-1 pt-0.5 text-center">{side(bottomOf(f), crossed?.bottom ?? false)}</span>
    </span>
  );
}

const Blank = ({ text, wide = false }: { text: string; wide?: boolean }) => (
  <span className={`inline-flex ${wide ? "min-h-11 min-w-24" : "min-h-7 min-w-16"} items-center justify-center rounded-md border-2 border-dashed border-slate-400 px-2 align-middle text-xs font-medium text-slate-600`}>{text}</span>
);

const Down = ({ says }: { says: string }) => (
  <p className="flex items-center gap-2 py-0.5 pl-7 text-xs font-medium text-slate-600">
    <svg width="14" height="26" viewBox="0 0 14 26" aria-hidden>
      <path d="M7 0V18" stroke={ORANGE} strokeWidth="2.5" />
      <path d="M1 16 7 26 13 16z" fill={ORANGE} />
    </svg>
    {says}
  </p>
);

/** What the student has so far, by row: the factors chosen, the results they've got right. */
export type Filled = { factors: (Factor | null)[]; result: string }[];

export function ChainView({ rows, filled }: { rows: readonly Chain[]; /** Null: worked in full. */ filled: Filled | null }) {
  return (
    <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-900 tabular-nums ring-1 ring-slate-200" data-testid={filled ? "chain-fill" : "chain-worked"}>
      {rows.map((c, r) => {
        const factors = filled ? filled[r].factors : c.factors;
        const result = filled ? filled[r].result : c.result;
        // The second step starts with the first one's answer.
        const start = r > 0 && filled ? filled[r - 1].result : c.start;
        const { crossedTop, crossedBottom } = cancel(c.from, factors);
        const chosen = factors.some(Boolean);
        const last = r === rows.length - 1;
        return (
          <div key={r}>
            {rows.length > 1 && <p className="mb-1 text-xs font-semibold text-slate-600">{r === 0 ? "Step 1" : "Step 2"}</p>}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
              {start ? <Quantity amount={start} unit={unitText(c.from, c.of)} crossed={crossedTop.has(-1)} strong /> : <Blank text="from step 1" />}
              {factors.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="font-semibold">
                    ×
                  </span>
                  <span className="sr-only">times</span>
                  {f ? (
                    <span className="inline-flex flex-col items-center">
                      <Fraction f={f} of={c.of} crossed={{ top: crossedTop.has(i), bottom: crossedBottom.has(i) }} />
                      <span className="mt-0.5 text-[11px] font-medium text-slate-600">{nameOf(f)}</span>
                    </span>
                  ) : (
                    <Blank text="factor?" wide />
                  )}
                </span>
              ))}
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 pl-1 text-base">
              <span className="font-semibold">=</span>
              {result ? <span className="font-bold text-[#006b30]">{result} {unitText(c.to, c.of)}</span> : <Blank text="?" />}
              {filled && chosen && !result && (
                <span className="text-xs font-medium text-slate-700" data-testid="units-left">
                  units left: <span className="font-semibold text-brand-700">{unitLeft(c.from, factors, c.of)}</span>
                </span>
              )}
            </p>
            {!last && <Down says="This answer starts step 2." />}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A molar mass added up: each element's subscript and atomic mass down to its
 * total, and the totals down to the sum. `totals` and `sum`: what to write in
 * those places (empty: a box still to fill).
 */
export function MolarView({ of, totals, sum }: { of: Formula; totals: readonly string[]; sum: string }) {
  const n = of.parts.length;
  const w = 340;
  const col = w / n;
  const mid = (i: number) => col * i + col / 2;
  const said = of.parts.map(([e, k], i) => `${k} ${e}, ${k} times ${mass3(ATOMIC_MASS[e])}${totals[i] ? ` is ${totals[i]}` : ""}.`).join(" ");
  const box = (x: number, y: number, wide: number) => <rect x={x - wide / 2} y={y - 16} width={wide} height="22" rx="4" fill="none" stroke={EDGE} strokeWidth="1.5" strokeDasharray="4 3" />;
  return (
    <svg viewBox={`0 0 ${w} 196`} className="mt-2 block h-auto w-full rounded-lg bg-slate-50 ring-1 ring-slate-200" role="img" aria-label={`Molar mass of ${formulaOf(of)}. ${said} ${sum ? `Molar mass: ${sum} grams per mole.` : "Add them for the molar mass."}`} data-testid="molar-view">
      <defs>
        <marker id="molar-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
          <path d="M0 0 10 5 0 10z" fill={ORANGE} />
        </marker>
      </defs>
      {of.parts.map(([e, k], i) => {
        const x = mid(i);
        return (
          <g key={e} textAnchor="middle" fill={INK} fontWeight="600">
            <text x={x} y="38" fontSize="30" fontWeight="700">
              {e}
              {k > 1 && (
                <tspan fontSize="20" dy="7" fill={COUNT}>
                  {k}
                </tspan>
              )}
            </text>
            <path d={`M${x} 50 V66`} stroke={ORANGE} strokeWidth="2.25" fill="none" markerEnd="url(#molar-arrow)" />
            <text x={x} y="86" fontSize="16">
              <tspan fill={COUNT}>{k}</tspan> × {mass3(ATOMIC_MASS[e])}
            </text>
            <path d={`M${x} 93 V108`} stroke={ORANGE} strokeWidth="2.25" fill="none" markerEnd="url(#molar-arrow)" />
            {totals[i] ? (
              <text x={x} y="128" fontSize="17" fontWeight="700">
                {totals[i]}
              </text>
            ) : (
              box(x, 127, 74)
            )}
            {i < n - 1 && (
              <text x={col * (i + 1)} y="128" fontSize="18">
                +
              </text>
            )}
            <path d={`M${x} 137 V${n > 1 ? 146 : 158}${n > 1 ? ` H${w / 2}` : ""}`} stroke={ORANGE} strokeWidth="2.25" fill="none" markerEnd={n > 1 ? undefined : "url(#molar-arrow)"} />
          </g>
        );
      })}
      {n > 1 && <path d={`M${w / 2} 145 V160`} stroke={ORANGE} strokeWidth="2.25" fill="none" markerEnd="url(#molar-arrow)" />}
      {sum ? (
        <text x={w / 2} y="182" textAnchor="middle" fontSize="19" fontWeight="700" fill={GOOD}>
          {sum} g/mol
        </text>
      ) : (
        <>
          {box(w / 2 - 22, 181, 84)}
          <text x={w / 2 + 28} y="182" fontSize="16" fontWeight="600" fill={INK}>
            g/mol
          </text>
        </>
      )}
    </svg>
  );
}

export const MolarWorked = ({ of }: { of: Formula }) => <MolarView of={of} totals={of.parts.map((p) => mass3(partMass(p)))} sum={mass3(molarMass(of))} />;

/** A worked example with its first `n` pieces written in: each row's factors, then its result. */
export function builtTo(rows: readonly Chain[], n: number): Filled | null {
  let left = n;
  const filled = rows.map((c) => {
    const factors = c.factors.map((f) => (left-- > 0 ? f : null));
    return { factors, result: left-- > 0 ? c.result : "" };
  });
  return left >= 0 ? null : filled;
}

const BALLS: Record<string, string> = { Al: "#c3c9cf", O: "#ef4444", C: "#475569", H: "#ffffff", Mg: "#a3d977", Br: "#c2703d" };
type Ball = [element: string, x: number, y: number, r: number];
const grid = (xs: number[], ys: number[], at: (i: number, j: number) => Ball) => ys.flatMap((_, j) => xs.map((_, i) => at(i, j)));
/** What each kind of substance is made of, and how to tell from its formula. */
const KIND_PICTURES: { is: string; example: string; of: string; balls: Ball[]; ring: [number, number, number, number] }[] = [
  { is: "An element", example: "Al", of: "atoms", balls: grid([18, 48, 78], [18, 46, 74], (i, j) => ["Al", 18 + 30 * i, 18 + 28 * j, 11]), ring: [4, 4, 28, 28] },
  { is: "Paired element", example: "O₂", of: "molecules", balls: [0, 1, 2, 3, 4, 5].flatMap((k): Ball[] => { const x = 24 + 48 * (k % 2); const y = 18 + 28 * Math.floor(k / 2); return [["O", x - 7, y, 10], ["O", x + 7, y, 10]]; }), ring: [4, 5, 40, 26] },
  { is: "Nonmetals only", example: "CH₄", of: "molecules", balls: [[24, 24], [72, 24], [24, 68], [72, 68]].flatMap(([x, y]): Ball[] => [["H", x - 11, y - 10, 6], ["H", x + 11, y - 10, 6], ["H", x - 11, y + 10, 6], ["H", x + 11, y + 10, 6], ["C", x, y, 11]]), ring: [4, 5, 40, 38] },
  { is: "Metal and nonmetal", example: "MgBr₂", of: "formula units", balls: grid([0, 1, 2, 3, 4, 5], [0, 1, 2], (i, j) => ["", i, j, 0]).map(([, i, j]): Ball => { const mg = i % 3 === (j % 2 ? 0 : 1); return [mg ? "Mg" : "Br", 11 + 15 * i, 20 + 27 * j, mg ? 6 : 7]; }), ring: [2, 10, 47, 20] },
];
export function KindsView() {
  return (
    <ul className="mt-2 grid grid-cols-2 gap-1.5" data-testid="kinds-view">
      {KIND_PICTURES.map((k) => (
        <li key={k.is} className="rounded-lg bg-slate-50 px-2 py-2 text-center ring-1 ring-slate-200">
          <p className="text-xs font-medium text-slate-700">
            {k.is}: <span className="font-semibold text-slate-900">{k.example}</span>
          </p>
          <svg viewBox="0 0 96 92" className="mx-auto my-1 block h-20" aria-hidden>
            {k.balls.map(([e, x, y, radius], i) => (
              <circle key={i} cx={x} cy={y} r={radius} fill={BALLS[e]} stroke="#334155" strokeWidth="1" />
            ))}
            <rect x={k.ring[0]} y={k.ring[1]} width={k.ring[2]} height={k.ring[3]} rx="9" fill="none" stroke={ORANGE} strokeWidth="2.5" />
          </svg>
          <p className="text-sm font-bold text-[#006b30]">{k.of}</p>
        </li>
      ))}
    </ul>
  );
}

/** Just the atomic masses, as the periodic table gives them. */
export function AtomicMasses({ of }: { of: Formula }) {
  return (
    <div className="mt-2" data-testid="atomic-masses">
      <p className="text-sm text-slate-700">
        {capital(of.name)}, <span className="font-semibold text-slate-900">{formulaOf(of)}</span>. From the periodic table:
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {of.parts.map(([e]) => (
          <li key={e} className="rounded-md bg-slate-50 px-3 py-1 text-center leading-tight ring-1 ring-slate-300">
            <span className="block text-lg font-bold text-slate-900">{e}</span>
            <span className="block text-sm font-medium text-slate-700 tabular-nums">{mass3(ATOMIC_MASS[e])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Stop = ({ name, value }: { name: string; value: string }) => (
  <p className="flex items-baseline justify-between gap-3 rounded-lg bg-slate-50 px-3 py-1.5 ring-1 ring-slate-300 max-sm:flex-col max-sm:items-center max-sm:gap-0 max-sm:px-1 max-sm:py-1">
    <span className="text-sm font-medium text-slate-700 max-sm:text-xs">{name}</span>
    <span className="text-lg font-bold whitespace-nowrap text-slate-900 tabular-nums max-sm:text-base">{value}</span>
  </p>
);

const Between = ({ says }: { says: string | null }) => <div className="max-sm:hidden">{says ? <Down says={says} /> : <div className="h-1.5" />}</div>;

/**
 * Mass, moles and particles of one sample, joined by arrows once molar mass has
 * been taught (`how`). On a phone they're side by side, to leave the particle
 * counter in view.
 */
export function PathView({ of, grams, moles, count, how }: { of: Substance; grams: string; moles: string; count: string; how: boolean }) {
  return (
    <div className="mt-2 max-sm:grid max-sm:grid-cols-3 max-sm:gap-1.5" data-testid="path-view">
      <Stop name="Mass" value={`${grams} g`} />
      <Between says={how ? `÷ ${mass3(molarMass(of))} g/mol, the molar mass of ${formulaOf(of)}` : null} />
      <Stop name="Moles" value={`${moles} mol`} />
      <Between says={how ? "× 6.02 × 10²³ per mole, Avogadro’s number" : null} />
      <Stop name={capital(of.particles)} value={count} />
    </div>
  );
}
