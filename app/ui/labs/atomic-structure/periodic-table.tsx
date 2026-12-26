"use client";

import { useState } from "react";
import { ELEMENTS, TABLE_MASS, placeOf } from "@/lib/labs/atomic-structure/atoms";

// The top of the periodic table: the first 20 elements in their real rows
// and columns, with the empty middle closed up. Press a box to see it large,
// each part named, for a student who has never read one.

const FIRST = ELEMENTS.slice(1).map((e, i) => ({ ...e, z: i + 1, mass: TABLE_MASS[i + 1] }));
/** Its column here: 1 and 2, then 13 to 18 moved up beside them. */
const column = (z: number) => {
  const { col } = placeOf(z);
  return col <= 2 ? col : col - 10;
};

/** One box, large, with an arrow to each part of it. */
export function ElementBox({ z }: { z: number }) {
  const e = FIRST[z - 1];
  const parts: [number, string][] = [
    [26, `Atomic number: ${z} proton${z === 1 ? "" : "s"}`],
    [62, "Symbol"],
    [91, "Name"],
    [112, "Atomic mass (an average)"],
  ];
  return (
    <svg viewBox="0 0 330 126" className="block h-auto w-full max-w-90" role="img" aria-label={`${e.name}. Atomic number ${z}, symbol ${e.symbol}, atomic mass ${e.mass}.`} data-testid="element-box">
      <rect x="4" y="4" width="112" height="118" rx="8" fill="#0e3247" stroke="#8fe9ff" strokeWidth="2" />
      <g fill="#eefaff" textAnchor="middle" style={{ fontFamily: "inherit" }}>
        <text x="60" y="31" fontSize="18" fontWeight="700">
          {z}
        </text>
        <text x="60" y="73" fontSize="38" fontWeight="700">
          {e.symbol}
        </text>
        <text x="60" y="95" fontSize="14" fontWeight="600">
          {e.name}
        </text>
        <text x="60" y="114" fontSize="14">
          {e.mass}
        </text>
      </g>
      {parts.map(([y, text]) => (
        <g key={text}>
          <path d={`M146 ${y} H124`} stroke="#ffb52e" strokeWidth="2" />
          <path d={`M126 ${y - 4} L118 ${y} L126 ${y + 4}z`} fill="#ffb52e" />
          <text x="152" y={y + 5} fontSize="14" fontWeight="600" fill="#eefaff">
            {text}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** `names`: with each element's name in its box, where there's room. */
export function PeriodicTable({ box = null, names = false }: { /** Shown large to begin with. */ box?: number | null; names?: boolean }) {
  const [seen, setSeen] = useState(box);
  return (
    <div data-testid="periodic-table">
      {seen ? <ElementBox z={seen} /> : <p className="text-xs text-slate-600">The first 20 elements. Press a box to see it large.</p>}
      <div className="mt-2 grid grid-cols-8 gap-0.5" role="group" aria-label="The first 20 elements of the periodic table">
        {FIRST.map((e) => (
          <button
            key={e.z}
            type="button"
            onClick={() => setSeen(e.z)}
            aria-pressed={seen === e.z}
            aria-label={`${e.name}, symbol ${e.symbol}, atomic number ${e.z}`}
            title={e.name}
            style={{ gridRow: placeOf(e.z).row, gridColumn: column(e.z) }}
            className={`min-w-0 overflow-hidden rounded py-0.5 text-center leading-tight ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 ${column(e.z) === 3 ? "ml-1.5" : ""} ${seen === e.z ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-900 ring-slate-300 hover:bg-slate-50"}`}
            data-testid={`element-${e.symbol}`}
          >
            <span className="block text-[11px] font-semibold">{e.z}</span>
            <span className="block text-base leading-5 font-bold">{e.symbol}</span>
            {names && <span className="block text-[9.5px] max-sm:hidden">{e.name}</span>}
            {names && <span className="block text-[10px] max-sm:hidden">{e.mass}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
