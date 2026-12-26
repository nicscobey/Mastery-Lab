"use client";

import { atomicMass, decimalOf, labelOf, relativeMass, type Mixture } from "@/lib/labs/atomic-structure/mass";

// An element's atomic mass, worked out with arrows: percent to decimal, and
// each relative mass down to the sum. One color for each isotope.

const COLORS = ["#5fd9c6", "#c9adff"] as const;

/** Just the data, as a problem gives it. */
export function MassData({ of }: { of: Mixture }) {
  return (
    <table className="mt-2 w-full border-collapse text-sm tabular-nums" data-testid="mass-data">
      <thead>
        <tr>
          {["Isotope", "Mass (amu)", "Percent abundance"].map((h) => (
            <th key={h} className="border border-slate-300 bg-slate-100 px-2 py-1 text-left font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {of.isotopes.map((i) => (
          <tr key={i.massNumber}>
            <th scope="row" className="border border-slate-300 px-2 py-1 text-left font-semibold">
              {labelOf(of, i)}
            </th>
            <td className="border border-slate-300 px-2 py-1">{i.mass}</td>
            <td className="border border-slate-300 px-2 py-1">{i.percent}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The sums with their arrows. `relative` and `total`: what to write in the last places (empty: a box still to fill). */
export function MassArrows({ of, decimals, relative, total }: { of: Mixture; decimals: boolean; relative: readonly [string, string]; total: string }) {
  const box = (x: number, y: number, w: number) => <rect x={x} y={y - 15} width={w} height="20" rx="4" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 3" />;
  const said = of.isotopes.map((i, k) => `${labelOf(of, i)}: ${i.mass} amu, ${i.percent} percent${relative[k] ? `, relative mass ${relative[k]} amu` : ""}.`).join(" ");
  return (
    <svg viewBox="-14 0 352 220" className="mt-3 block h-auto w-full" role="img" aria-label={`${said} ${total ? `Atomic mass: ${total} amu.` : "Add the relative masses for the atomic mass."}`} data-testid="mass-arrows">
      <defs>
        <marker id="mass-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 10 5 0 10z" fill="#ffb52e" />
        </marker>
      </defs>
      {of.isotopes.map((i, k) => {
        const y = 16 + k * 76;
        const color = COLORS[k];
        return (
          <g key={i.massNumber} fill="#eefaff" fontSize="16" fontWeight="600">
            <text x="4" y={y} fill={color} fontWeight="700">
              {labelOf(of, i)}
            </text>
            <text x="78" y={y} fontSize="14">
              {i.percent}%
              <tspan fill="#a6c9da" fontWeight="500">
                {" "}
                of {of.name} atoms
              </tspan>
            </text>
            <text x="4" y={y + 42}>
              {i.mass}
            </text>
            <text x="59" y={y + 42}>
              ×
            </text>
            {decimals || relative[k] ? (
              <text x="78" y={y + 42}>
                {decimalOf(i)}
              </text>
            ) : (
              box(76, y + 42, 58)
            )}
            <text x="146" y={y + 42}>
              =
            </text>
            {relative[k] ? (
              <text x="168" y={y + 42} fill={color}>
                {relative[k]}
              </text>
            ) : (
              box(166, y + 42, 56)
            )}
            <text x="228" y={y + 42} fontSize="12" fill="#a6c9da" fontWeight="500">
              relative mass
            </text>
            <path d={`M100 ${y + 6} V${y + 24}`} fill="none" stroke="#ffb52e" strokeWidth="2.25" markerEnd="url(#mass-arrow)" />
          </g>
        );
      })}
      <g fill="none" stroke="#ffb52e" strokeWidth="2.25" markerEnd="url(#mass-arrow)">
        <path d="M192 65 V66 Q192 71 186 71 H0 Q-8 71 -8 79 V197 Q-8 205 0 205 H4" />
        <path d="M192 141 V158 Q192 166 184 166 H120 Q112 166 112 174 V190" />
      </g>
      <g fill="#eefaff" fontSize="16" fontWeight="600">
        {relative[0] ? (
          <text x="10" y="210" fill={COLORS[0]}>
            {relative[0]}
          </text>
        ) : (
          box(6, 210, 56)
        )}
        <text x="70" y="210">
          +
        </text>
        {relative[1] ? (
          <text x="90" y="210" fill={COLORS[1]}>
            {relative[1]}
          </text>
        ) : (
          box(86, 210, 56)
        )}
        <text x="150" y="210">
          =
        </text>
        {total ? (
          <text x="170" y="210" fontWeight="700">
            {total} amu
          </text>
        ) : (
          box(168, 210, 60)
        )}
        <text x="334" y="210" textAnchor="end" fontSize="12" fill="#a6c9da" fontWeight="500">
          atomic mass
        </text>
      </g>
    </svg>
  );
}

/** The sums worked out in full. */
export const MassWorked = ({ of }: { of: Mixture }) => <MassArrows of={of} decimals relative={[relativeMass(of.isotopes[0]), relativeMass(of.isotopes[1])]} total={atomicMass(of)} />;
