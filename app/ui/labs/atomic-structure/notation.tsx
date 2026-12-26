"use client";

import { ELEMENTS, chargeMark, chargeOf, massNumber, signed, spoken, type Counts } from "@/lib/labs/atomic-structure/atoms";

// Element notation, drawn large: as a symbol, and with arrows from the
// particle counts to the number each one becomes.

// The hologram's own colors, for a dark card.
const P = "#ff8b82";
const N = "#c0ced9";
const E = "#7dbbff";
const QUIET = "#a6c9da";

/** The symbol alone: mass number top left, atomic number bottom left, charge top right (nothing when neutral). */
export function BigNotation({ atom }: { atom: Counts }) {
  return (
    <p className="flex items-center justify-center gap-1 py-1 text-slate-900" data-testid="big-notation">
      <span className="sr-only">{spoken(atom)}</span>
      <span aria-hidden className="flex flex-col items-end text-2xl leading-8 font-semibold tabular-nums">
        <span>{massNumber(atom)}</span>
        <span>{atom.p}</span>
      </span>
      <span aria-hidden className="text-6xl leading-none font-semibold">
        {ELEMENTS[atom.p].symbol}
      </span>
      <span aria-hidden className="min-w-4 self-start text-2xl leading-8 font-semibold">
        {chargeMark(chargeOf(atom))}
      </span>
    </p>
  );
}

/**
 * Where each number comes from: three small sums on the left, an arrow from
 * each to its place on the symbol. Protons red, neutrons gray, electrons
 * blue, as in the builder (and named, so color isn't the only sign).
 */
export function NotationArrows({ counts }: { counts: Counts }) {
  const { p, n, e } = counts;
  const q = chargeOf(counts);
  const symbol = ELEMENTS[p].symbol || "?";
  const text = { fontFamily: "inherit" } as const;
  // Leaves room for a wide symbol (Mg) between the numbers.
  const left = 236;
  const right = left + (symbol.length > 1 ? 74 : 46);
  return (
    <svg viewBox="0 0 352 222" className="block h-auto w-full" role="img" aria-label={`${p ? spoken(counts) : "No element yet"}. Mass number: ${p} protons plus ${n} neutrons. Atomic number: ${p} protons. Charge: ${p} protons minus ${e} electrons.`} data-testid="notation-arrows">
      <defs>
        <marker id="atom-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 10 5 0 10z" fill="#ffb52e" />
        </marker>
      </defs>
      <g style={text} fill="#eefaff">
        <text x="4" y="16" fontSize="13" fontWeight="600" fill={QUIET}>
          Charge
        </text>
        <text x="4" y="38" fontSize="17" fontWeight="600">
          <tspan fill={P}>{p}</tspan> − <tspan fill={E}>{e}</tspan> = {signed(q)}
        </text>
        <text x="4" y="92" fontSize="13" fontWeight="600" fill={QUIET}>
          Mass number
        </text>
        <text x="4" y="114" fontSize="17" fontWeight="600">
          <tspan fill={P}>{p}</tspan> + <tspan fill={N}>{n}</tspan> = {p + n}
        </text>
        <text x="4" y="162" fontSize="13" fontWeight="600" fill={QUIET}>
          Atomic number
        </text>
        <text x="4" y="184" fontSize="17" fontWeight="600">
          <tspan fill={P}>{p}</tspan> {p === 1 ? "proton" : "protons"}
        </text>
        {/* The symbol */}
        <text x={left} y="112" fontSize="24" fontWeight="700" textAnchor="end">
          {p + n}
        </text>
        <text x={left} y="158" fontSize="24" fontWeight="700" textAnchor="end">
          {p}
        </text>
        <text x={left + 4} y="152" fontSize="58" fontWeight="600">
          {symbol}
        </text>
        <text x={right + 2} y="106" fontSize="24" fontWeight="700">
          {chargeMark(q)}
        </text>
        {q === 0 && <rect x={right + 3} y="86" width="22" height="22" rx="4" fill="none" stroke="#94a3b8" strokeDasharray="3 3" />}
      </g>
      <g fill="none" stroke="#ffb52e" strokeWidth="2.25" markerEnd="url(#atom-arrow)">
        <path d={`M128 32 H${right - 2} Q${right + 13} 32 ${right + 13} 48 V78`} />
        <path d="M122 109 H198" />
        <path d="M112 179 H152 Q180 179 199 159" />
      </g>
      <g fontSize="12" fontWeight="600">
        <text x="4" y="214" fill={P}>
          ● protons
        </text>
        <text x="76" y="214" fill={N}>
          ● neutrons
        </text>
        <text x="156" y="214" fill={E}>
          ● electrons
        </text>
        {q === 0 && (
          <text x="348" y="194" textAnchor="end" fill={QUIET} fontWeight="500">
            neutral: charge left blank
          </text>
        )}
      </g>
    </svg>
  );
}
