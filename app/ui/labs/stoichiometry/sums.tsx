"use client";

import { Fragment } from "react";
import { equationText, sig, type Limiting, type MassMass, type Reaction } from "@/lib/labs/stoichiometry/chem";

// The sums, drawn: the BCA mole table with arrows from each number to where
// it's used next. `null` for a number leaves an empty box to fill in.

const INK = "#0f172a";
const SOFT = "#475569";
const ARROW = "#e08a00";
const KNOWN = "#0f766e";
const WANTED = "#6d28d9";

const Defs = ({ id }: { id: string }) => (
  <defs>
    <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M0 0 10 5 0 10z" fill={ARROW} />
    </marker>
  </defs>
);
const Arrow = ({ d, id }: { d: string; id: string }) => <path d={d} fill="none" stroke={ARROW} strokeWidth="2.25" markerEnd={`url(#${id})`} />;
const Box = ({ x, y, w }: { x: number; y: number; w: number }) => <rect x={x} y={y - 15} width={w} height="20" rx="4" fill="#fff" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 3" />;
/** A stacked fraction, centered at x, on the line at y. */
function Frac({ x, y, top, bottom, size = 13 }: { x: number; y: number; top: React.ReactNode; bottom: React.ReactNode; size?: number }) {
  return (
    <g fontSize={size} textAnchor="middle">
      <text x={x} y={y - 9}>
        {top}
      </text>
      <path d={`M${x - 8} ${y - 5} H${x + 8}`} stroke={INK} strokeWidth="1.5" />
      <text x={x} y={y + size - 5}>
        {bottom}
      </text>
    </g>
  );
}

/** A balanced equation, big, with its coefficients picked out. */
export function BigEquation({ reaction, ratio }: { reaction: Reaction; /** Two substances to compare. */ ratio?: [number, number] | null }) {
  return (
    <div className="mt-2 text-center" data-testid="big-equation">
      <p className={`${reaction.species.length > 3 ? "text-[17px] max-sm:text-[15px]" : "text-xl max-sm:text-lg"} font-semibold text-slate-900`} aria-label={equationText(reaction)}>
        {reaction.species.map((x, i) => {
          const before = i === 0 ? null : reaction.species[i - 1].made !== x.made ? "→" : "+";
          return (
            <Fragment key={x.formula}>
              {before && <span className={`${reaction.species.length > 3 ? "px-0.5" : "px-1.5"} text-slate-600`}>{before} </span>}
              <span className="whitespace-nowrap">
                {x.coef > 1 && <span className="mr-0.5 rounded bg-amber-100 px-1 font-bold text-amber-900">{x.coef}</span>}
                {x.formula}
              </span>
            </Fragment>
          );
        })}
      </p>
      {ratio && (
        <p className="mt-2 text-sm text-slate-800">
          Mole ratio of {reaction.species[ratio[0]].formula} to {reaction.species[ratio[1]].formula}:{" "}
          <span className="font-bold">
            {reaction.species[ratio[0]].coef} : {reaction.species[ratio[1]].coef}
          </span>
        </p>
      )}
    </div>
  );
}

export type MassShown = {
  /** The moles from the grams; null: still to fill in; undefined: not come to yet. */
  mol?: boolean | null;
  before?: boolean;
  /** By substance. */
  change?: (boolean | null | undefined)[];
  after?: boolean;
  grams?: boolean | null;
};
/** How much of the worked example shows at each of Salty's lines. */
export function massStage(m: MassMass, stage: number): MassShown {
  return { mol: stage >= 1 || undefined, before: stage >= 2, change: m.change.map(() => stage >= 3 || undefined), after: stage >= 4, grams: stage >= 5 || undefined };
}
export const ALL_SHOWN = (m: MassMass) => massStage(m, 5);

/** Grams → moles → the BCA table → moles → grams. */
export function MassMap({ m, shown }: { m: MassMass; shown: MassShown }) {
  const { species } = m.reaction;
  const [a, z] = [species[m.from], species[m.to]];
  const W = 408;
  const x0 = 26;
  const w = (W - x0 - 2) / species.length;
  const mid = (i: number) => x0 + w * (i + 0.5);
  const rows = { B: 76, C: 104, A: 172 };
  const rh = 28;
  const id = `mm-${a.formula.replace(/\W/g, "")}${species.length}${shown.after ? "a" : "b"}`;
  const cell = (row: "B" | "C" | "A", i: number): string | null | undefined => {
    const x = species[i];
    if (row === "B") return !shown.before ? undefined : i === m.from ? sig(m.mol) : x.made ? "0" : "XS";
    const c = i === m.from ? shown.before && (shown.change?.[i] ?? undefined) : shown.change?.[i];
    if (row === "C") return c === null ? null : c ? `${x.made ? "+" : "−"}${sig(m.change[i])}` : undefined;
    return !shown.after ? undefined : i === m.from ? "0" : x.made ? sig(m.change[i]) : "XS";
  };
  const color = (i: number) => (i === m.from ? KNOWN : i === m.to ? WANTED : INK);
  const ratio = shown.change?.[m.to];
  // Only as much as has been come to: the grams and moles, then the table, then the grams again.
  const height = shown.grams !== undefined ? 248 : shown.before ? 204 : 28;
  const say = [
    `${equationText(m.reaction)}.`,
    `${sig(m.grams)} grams of ${a.formula}${shown.mol ? ` divided by ${a.molarMass.toFixed(2)} grams per mole is ${sig(m.mol)} moles` : ""}.`,
    ...(["B", "C", "A"] as const).map((r) => {
      const c = species.map((x, i) => [x.formula, cell(r, i)] as const).filter(([, v]) => v);
      return c.length ? `${{ B: "Before", C: "Change", A: "After" }[r]}: ${c.map(([f, v]) => `${f} ${v}`).join(", ")}.` : "";
    }),
    shown.grams ? `${sig(m.toMol)} moles of ${z.formula} times ${z.molarMass.toFixed(2)} is ${sig(m.toGrams)} grams.` : "",
  ].join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="mt-2 block h-auto w-full overflow-hidden" role="img" aria-label={say} data-testid="mass-map">
      <Defs id={id} />
      <g fill={INK} fontSize="15" fontWeight="600">
        <text x="4" y="19">
          <tspan fill={KNOWN}>
            {sig(m.grams)} g {a.formula}
          </tspan>
          {shown.mol !== undefined && <tspan>{`  ÷  ${a.molarMass.toFixed(2)} g/mol  =`}</tspan>}
        </text>
        {shown.mol && (
          <text x="284" y="19" fill={KNOWN}>
            {sig(m.mol)} mol
          </text>
        )}
        {shown.mol === null && (
          <>
            <Box x={282} y={19} w={70} />
            <text x="358" y="19">
              mol
            </text>
          </>
        )}
        {/* The equation, a substance over each column */}
        {species.map((x, i) => (
          <g key={x.formula} textAnchor="middle">
            <text x={mid(i)} y="62" fontSize={species.length > 4 ? 14 : 16} fill={color(i)}>
              {x.coef > 1 && <tspan fontWeight="800">{x.coef} </tspan>}
              {x.formula}
            </text>
            {i > 0 && (
              <text x={x0 + w * i} y="62" fontSize="14" fill={SOFT}>
                {species[i - 1].made !== x.made ? "→" : "+"}
              </text>
            )}
          </g>
        ))}
        {(["B", "C", "A"] as const).map((r) => (
          <g key={r}>
            <text x="11" y={rows[r] + 19} textAnchor="middle" fontWeight="800">
              {r}
            </text>
            {species.map((x, i) => {
              const v = cell(r, i);
              return (
                <g key={x.formula}>
                  <rect x={x0 + w * i} y={rows[r]} width={w} height={rh} fill={r === "C" ? "#f8fafc" : "#fff"} stroke="#94a3b8" />
                  {v === null ? (
                    <Box x={mid(i) - 27} y={rows[r] + 19} w={54} />
                  ) : (
                    v !== undefined && (
                      <text x={mid(i)} y={rows[r] + 19} textAnchor="middle" fill={v === "XS" || v === "0" ? SOFT : color(i)}>
                        {v}
                      </text>
                    )
                  )}
                </g>
              );
            })}
          </g>
        ))}
        {/* Where each number goes next */}
        {shown.before && <Arrow id={id} d={`M312 25 V32 Q312 38 306 38 H${x0 + w * m.from + 12} Q${x0 + w * m.from + 6} 38 ${x0 + w * m.from + 6} 44 V${rows.B - 1}`} />}
        {/* The student decides what goes on top, so it isn't given away while they do. */}
        {ratio !== undefined && (
          <>
            <Arrow id={id} d={`M${mid(m.from)} ${rows.C + rh + 1} V${rows.C + rh + 14} Q${mid(m.from)} ${rows.C + rh + 20} ${mid(m.from) + 6} ${rows.C + rh + 20} H${mid(m.to) - 6} Q${mid(m.to)} ${rows.C + rh + 20} ${mid(m.to)} ${rows.C + rh + 14} V${rows.C + rh + 3}`} />
            <rect x={(mid(m.from) + mid(m.to)) / 2 - 24} y={rows.C + rh + 3} width="48" height="35" fill="#fff" />
            <text x={(mid(m.from) + mid(m.to)) / 2 - 15} y={rows.C + rh + 25} textAnchor="middle">
              ×
            </text>
            <Frac x={(mid(m.from) + mid(m.to)) / 2 + 8} y={rows.C + rh + 24} top={<tspan fill={WANTED}>{ratio === null ? "?" : z.coef}</tspan>} bottom={<tspan fill={KNOWN}>{ratio === null ? "?" : a.coef}</tspan>} />
          </>
        )}
        {shown.grams !== undefined && (
          <>
            <Arrow id={id} d={`M${mid(m.to)} ${rows.A + rh + 1} V${rows.A + rh + 6} Q${mid(m.to)} ${rows.A + rh + 11} ${mid(m.to) - 6} ${rows.A + rh + 11} H44 Q38 ${rows.A + rh + 11} 38 ${rows.A + rh + 16} V${rows.A + rh + 24}`} />
            <text x="4" y="242">
              <tspan fill={WANTED}>{sig(m.toMol)} mol</tspan>
              {`  ×  ${z.molarMass.toFixed(2)} g/mol  =`}
            </text>
            {shown.grams ? (
              <text x="270" y="242" fontWeight="800" fill={WANTED}>
                {sig(m.toGrams)} g {z.formula}
              </text>
            ) : (
              <>
                <Box x={268} y={242} w={64} />
                <text x="338" y="242">
                  g {z.formula}
                </text>
              </>
            )}
          </>
        )}
      </g>
    </svg>
  );
}

export type LimitShown = { a?: boolean | null; b?: boolean | null; which?: boolean | null; left?: boolean | null };
export const limitStage = (stage: number): LimitShown => ({ a: stage >= 1 || undefined, b: stage >= 2 || undefined, which: stage >= 3 || undefined, left: stage >= 4 || undefined });

/** What each reactant could make, which one runs out, and what's left of the other. */
export function LimitMap({ l, shown }: { l: Limiting; shown: LimitShown }) {
  const { species } = l.reaction;
  const z = species[l.to];
  const i = l.limiting;
  const [lim, other] = [species[i], species[1 - i]];
  const id = `lm-${species[0].formula.replace(/\W/g, "")}${shown.left ? "l" : "w"}`;
  const lane = (k: 0 | 1, y: number, state: boolean | null | undefined) => (
    <g>
      <text x="4" y={y} fill={k === 0 ? KNOWN : "#9a3412"}>
        {sig(l.mol[k])} mol {species[k].formula}
      </text>
      {state !== undefined && (
        <>
          <text x="151" y={y}>
            ×
          </text>
          <Frac x={175} y={y} top={z.coef} bottom={species[k].coef} />
          <text x="193" y={y}>
            =
          </text>
          {state ? (
            <text x="212" y={y} fill={WANTED}>
              {sig(l.makes[k])} mol {z.formula}
            </text>
          ) : (
            <>
              <Box x={210} y={y} w={62} />
              <text x="278" y={y}>
                mol {z.formula}
              </text>
            </>
          )}
        </>
      )}
      {shown.which && k === i && (
        <text x="404" y={y} textAnchor="end" fontSize="12.5" fill="#9a5b00">
          ← less
        </text>
      )}
    </g>
  );
  const say = `${equationText(l.reaction)}. ${[0, 1].map((k) => `${sig(l.mol[k])} moles of ${species[k].formula}${(k === 0 ? shown.a : shown.b) ? ` could make ${sig(l.makes[k])} moles of ${z.formula}` : ""}.`).join(" ")} ${shown.which ? `${lim.formula} makes less, so it is the limiting reactant.` : ""} ${shown.left ? `${sig(l.used)} moles of ${other.formula} are used and ${sig(l.left)} are left.` : ""}`;
  const extra = shown.left !== undefined;
  return (
    <svg viewBox={`0 0 408 ${extra ? 246 : shown.which ? 158 : 118}`} className="mt-2 block h-auto w-full" role="img" aria-label={say} data-testid="limit-map">
      <Defs id={id} />
      <g fill={INK} fontSize="15" fontWeight="600">
        <text x="204" y="17" textAnchor="middle" fontSize="16">
          {equationText(l.reaction)}
        </text>
        {lane(0, 56, shown.a)}
        {lane(1, 100, shown.b)}
        {shown.which && (
          <>
            <Arrow id={id} d={i === 0 ? "M382 62 V130 Q382 140 372 140 H330" : "M382 106 V130 Q382 140 372 140 H330"} />
            <text x="4" y="145">
              Limiting reactant: <tspan fontWeight="800">{lim.formula}</tspan>. It runs out first.
            </text>
          </>
        )}
        {extra && (
          <>
            <text x="4" y="190">
              {other.formula} used:
            </text>
            <text x="172" y="190" textAnchor="end">
              {sig(l.mol[i])} ×
            </text>
            <Frac x={188} y={190} top={other.coef} bottom={lim.coef} />
            <text x="206" y="190">
              = <tspan fill="#9a3412">{sig(l.used)} mol</tspan>
            </text>
            <Arrow id={id} d="M252 196 V204 Q252 210 246 210 H206 Q200 210 200 216 V222" />
            <text x="4" y="238">
              {other.formula} left:
            </text>
            <text x="172" y="238" textAnchor="end">
              {sig(l.mol[1 - i])} −
            </text>
            <text x="180" y="238" fill="#9a3412">
              {sig(l.used)}
            </text>
            <text x="236" y="238">
              =
            </text>
            {shown.left ? (
              <text x="256" y="238" fontWeight="800">
                {sig(l.left)} mol
              </text>
            ) : (
              <>
                <Box x={254} y={238} w={62} />
                <text x="322" y="238">
                  mol
                </text>
              </>
            )}
          </>
        )}
      </g>
    </svg>
  );
}

/** Actual over theoretical, times 100. `from`: the weighings the actual yield comes from. */
export function YieldMap({ actual, theoretical, percent, from }: { actual: string | null; theoretical: string; percent: string | null | undefined; from?: [string, string] | null }) {
  const y = from ? 84 : 30;
  const id = `ym-${from ? "own" : "ex"}`;
  return (
    <svg viewBox={`0 0 408 ${y + 42}`} className="mt-2 block h-auto w-full" role="img" aria-label={`Actual yield ${actual ? `${actual} grams` : "to find"}, theoretical yield ${theoretical} grams${percent ? `, percent yield ${percent} percent` : ""}.`} data-testid="yield-map">
      <Defs id={id} />
      <g fill={INK} fontSize="15" fontWeight="600">
        {from && (
          <>
            <text x="4" y="19">
              {from[0]} g − {from[1]} g =
            </text>
            {actual ? (
              <text x="172" y="19" fill={KNOWN}>
                {actual} g
              </text>
            ) : (
              <>
                <Box x={170} y={19} w={56} />
                <text x="232" y="19">
                  g
                </text>
              </>
            )}
            <text x="404" y="19" textAnchor="end" fontSize="12" fill={SOFT}>
              last weighing − dish
            </text>
            {percent !== undefined && <Arrow id={id} d={`M194 25 V40 Q194 48 186 48 H164 Q156 48 156 56 V${y - 27}`} />}
          </>
        )}
        {(percent !== undefined || !from) && (
          <>
            <text x="4" y={y - 8} fontSize="13" fill={SOFT}>
              actual yield
            </text>
            <text x="4" y={y + 22} fontSize="13" fill={SOFT}>
              theoretical yield
            </text>
            <text x="156" y={y - 8} textAnchor="middle" fill={KNOWN}>
              {actual} g
            </text>
            <path d={`M118 ${y} H194`} stroke={INK} strokeWidth="1.75" />
            <text x="156" y={y + 22} textAnchor="middle" fill={WANTED}>
              {theoretical} g
            </text>
            {percent !== undefined && (
              <text x="206" y={y + 6}>
                × 100 =
              </text>
            )}
            {percent === null && (
              <>
                <Box x={272} y={y + 6} w={58} />
                <text x="336" y={y + 6}>
                  %
                </text>
              </>
            )}
            {percent && (
              <text x="274" y={y + 6} fontWeight="800">
                {percent}%
              </text>
            )}
          </>
        )}
      </g>
    </svg>
  );
}
