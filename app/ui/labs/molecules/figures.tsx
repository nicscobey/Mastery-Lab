import { ARROW, EDGE, INK, PANEL, PAPER, SOFT } from "../guided/ink";
import { ELEMENTS, canHydrogenBond, domainsOf, isPolar, moleculeOf, shapeOfMolecule, strongestForce, deltaEN, enText, minus, type Bond, type El, type Molecule } from "@/lib/labs/molecules/chem";

// The pictures on the cards: Lewis structures drawn flat, as in the class
// notes, and ΔEN worked out with arrows down to its place on the scale.

type Side = "left" | "right" | "up" | "down";
const STEP: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", up: "down", down: "up" };

/** Two dots beside a symbol. */
function Pair({ x, y, at }: { x: number; y: number; at: Side }) {
  const [dx, dy] = STEP[at];
  const cx = x + dx * 17;
  const cy = y + dy * 17;
  return (
    <>
      <circle cx={cx - dy * 4.5} cy={cy - dx * 4.5} r={2.4} />
      <circle cx={cx + dy * 4.5} cy={cy + dx * 4.5} r={2.4} />
    </>
  );
}

const said = (m: Molecule) =>
  `Lewis structure of ${m.formula}. ${m.center} in the center with ${m.pairs || "no"} lone pair${m.pairs === 1 ? "" : "s"}, joined to ${m.bonds.map((b) => `${b.to} by a ${["", "single", "double", "triple"][b.order]} bond`).join(", ")}.`;

/** A Lewis structure: the center atom's bonds go left and right first, then down and up, with its lone pairs in the places left. */
export function Lewis({ m }: { m: Molecule }) {
  const order: Side[] = ["left", "right", "down", "up"];
  const sides = order.slice(0, m.bonds.length);
  const free = (["up", "down", "right", "left"] as Side[]).filter((s) => !sides.includes(s)).slice(0, m.pairs);
  const tall = sides.includes("up") ? 72 : 32;
  const deep = sides.includes("down") ? 72 : 32;
  const outer = (b: Bond, s: Side) => {
    const [dx, dy] = STEP[s];
    const x = dx * 52;
    const y = dy * 46;
    const lone = (["up", "down", "left", "right"] as Side[]).filter((k) => k !== OPPOSITE[s]).slice(0, 3);
    // Two lone pairs sit across the bond from each other.
    const places = b.lone === 2 ? lone.filter((k) => (dx ? k === "up" || k === "down" : k === "left" || k === "right")) : lone.slice(0, b.lone);
    return (
      <g key={s}>
        {Array.from({ length: b.order }, (_, i) => {
          const off = (i - (b.order - 1) / 2) * 6;
          return <line key={i} x1={dx * 13 + dy * off} y1={dy * 13 + dx * off} x2={x - dx * 13 + dy * off} y2={y - dy * 13 + dx * off} stroke="currentColor" strokeWidth={2.4} />;
        })}
        <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={20} fontWeight={600}>
          {b.to}
        </text>
        {places.map((k) => (
          <Pair key={k} x={x} y={y} at={k} />
        ))}
      </g>
    );
  };
  return (
    <svg viewBox={`-90 ${-tall} 180 ${tall + deep}`} className="mx-auto block w-full text-slate-900" style={{ maxHeight: (tall + deep) * 1.15 }} fill="currentColor" role="img" aria-label={said(m)} data-testid="lewis">
      <text x={0} y={0} textAnchor="middle" dominantBaseline="central" fontSize={20} fontWeight={600}>
        {m.center}
      </text>
      {free.map((k) => (
        <Pair key={k} x={0} y={0} at={k} />
      ))}
      {m.bonds.map((b, i) => outer(b, sides[i]))}
    </svg>
  );
}

/** ΔEN's scale, from the notes. `at`: where a bond falls on it. */
export function Scale({ at = null }: { at?: number | null }) {
  // The three ranges get the room their words need, not their true widths.
  const zones = [
    { from: 0, to: 0.4, x: 6, w: 84, name: ["nonpolar", "covalent"], tint: "#2fa34a" },
    { from: 0.4, to: 1.7, x: 90, w: 128, name: ["polar", "covalent"], tint: "#eda100" },
    { from: 1.7, to: 3.3, x: 218, w: 86, name: ["ionic"], tint: "#e0453a" },
  ];
  const x = (v: number) => {
    const z = zones.find((k) => v <= k.to) ?? zones[2];
    return z.x + ((Math.min(v, 3.3) - z.from) / (z.to - z.from)) * z.w;
  };
  return (
    <g>
      {zones.map((z) => (
        <g key={z.from}>
          <rect x={z.x} y={0} width={z.w} height={34} fill={z.tint} fillOpacity={0.2} stroke={EDGE} />
          {z.name.map((n, i) => (
            <text key={n} x={z.x + z.w / 2} y={z.name.length === 1 ? 17 : 11 + i * 13} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={600} fill={INK}>
              {n}
            </text>
          ))}
        </g>
      ))}
      {[0, 0.4, 1.7].map((v) => (
        <text key={v} x={x(v) + (v === 0 ? 0 : 0)} y={47} textAnchor={v === 0 ? "start" : "middle"} fontSize={12} fill={INK}>
          {v}
        </text>
      ))}
      <text x={6} y={62} fontSize={11} fill={SOFT}>
        Above 1.7 between two nonmetals: still polar covalent
      </text>
      {at !== null && <path d={`M${x(at)} 1 l-6 -10 h12 z`} fill={ARROW} />}
    </g>
  );
}

const box = (x: number, y: number, w: number, text: string, strong = false) => (
  <g>
    <rect x={x - w / 2} y={y - 13} width={w} height={26} rx={6} fill={strong ? PANEL : PAPER} stroke={strong ? ARROW : EDGE} />
    <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={15} fontWeight={700} fill={INK}>
      {text}
    </text>
  </g>
);

/** ΔEN worked out: each number from its atom, down into the subtraction, and the answer onto the scale. */
export function WorkedDelta({ bond: [a, b] }: { bond: readonly [El, El] }) {
  const d = deltaEN(a, b);
  const zoneX = d <= 0.4 ? 6 + (d / 0.4) * 84 : d <= 1.7 ? 90 + ((d - 0.4) / 1.3) * 128 : 218 + ((d - 1.7) / 1.6) * 86;
  return (
    <svg viewBox="0 0 310 232" className="mt-1 block w-full" role="img" aria-label={`${a} has an electronegativity of ${enText(a)} and ${b} has ${enText(b)}. Subtract: ΔEN is ${d.toFixed(2)}.`} data-testid="worked-delta">
      <defs>
        <marker id="mol-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={ARROW} />
        </marker>
      </defs>
      {[a, b].map((el, i) => (
        <text key={i} x={i ? 225 : 85} y={12} textAnchor="middle" fontSize={13} fill={INK}>
          <tspan fontWeight={700}>{el}</tspan> ({ELEMENTS[el].name})
        </text>
      ))}
      {box(85, 34, 58, enText(a))}
      {box(225, 34, 58, enText(b))}
      <g stroke={ARROW} strokeWidth={2} fill="none" markerEnd="url(#mol-arrow)">
        <path d="M85 49 L85 73" />
        <path d="M225 49 C225 64 165 56 159 73" />
        <path d="M194 90 L213 90" />
        <path d={`M240 105 C240 140 ${zoneX} 122 ${zoneX} 150`} />
      </g>
      <text x={8} y={90} dominantBaseline="central" fontSize={15} fontWeight={700} fill={INK}>
        ΔEN = |
      </text>
      {box(85, 90, 50, enText(a))}
      <text x={118} y={90} textAnchor="middle" dominantBaseline="central" fontSize={16} fontWeight={700} fill={INK}>
        −
      </text>
      {box(153, 90, 50, enText(b))}
      <text x={184} y={90} textAnchor="middle" dominantBaseline="central" fontSize={16} fontWeight={700} fill={INK}>
        |
      </text>
      {box(243, 90, 56, d.toFixed(2), true)}
      <text x={8} y={118} fontSize={11} fill={SOFT}>
        The bars | | mean: drop any minus sign
      </text>
      <g transform="translate(0 162)">
        <Scale at={d} />
      </g>
    </svg>
  );
}

/** The two numbers, and the scale: the subtraction is the student's. */
export function BondData({ bond: [a, b] }: { bond: readonly [El, El] }) {
  return (
    <div data-testid="bond-data">
      <EnList els={[a, b]} />
      <svg viewBox="0 0 310 66" className="mt-2 block w-full" role="img" aria-label="ΔEN up to 0.4 is nonpolar covalent. Above 0.4 and up to 1.7 is polar covalent. Above 1.7 is ionic, unless both atoms are nonmetals.">
        <Scale />
      </svg>
    </div>
  );
}

/** When each pair came apart, as bars from the coldest. */
export function Temps() {
  const LOW = -200;
  return (
    <div className="mt-2 space-y-1" data-testid="temps">
      {(["ch4", "ch3cl", "h2o"] as const).map((id) => {
        const { formula, boils } = moleculeOf(id);
        return (
          <div key={id} className="flex items-center gap-2 text-sm text-slate-900">
            <span className="w-12 font-semibold">{formula}</span>
            <span className="h-3.5 flex-1 rounded-sm bg-slate-100" aria-hidden>
              <span className="block h-full rounded-sm bg-amber-500" style={{ width: `${((boils! - LOW) / (110 - LOW)) * 100}%` }} />
            </span>
            <span className="w-16 text-right font-semibold tabular-nums">{minus(boils!)} °C</span>
          </div>
        );
      })}
    </div>
  );
}

/** From a Lewis structure to liquid or gas, each step leading to the next. */
export function Chain({ m }: { m: Molecule }) {
  const { atoms, pairs } = domainsOf(m);
  const polar = isPolar(m);
  const rows: [string, string][] = [
    ["Lewis structure", `${atoms} bonds, ${pairs} lone pair${pairs === 1 ? "" : "s"}`],
    ["Shape", shapeOfMolecule(m).shape],
    ["Dipoles", polar ? "don't cancel: polar" : "cancel: nonpolar"],
    ["Strongest force", `${strongestForce(m)}${canHydrogenBond(m) ? ` (H on ${m.center})` : ""}`],
    ["Boils at", `${minus(m.boils!)} °C`],
    ["At 25 °C", m.boils! > 25 ? "liquid" : "gas"],
  ];
  return (
    <ol className="mt-2" aria-label={`${m.name}, step by step`} data-testid="chain">
      {rows.map(([what, is], i) => (
        <li key={what}>
          {i > 0 && (
            <svg viewBox="0 0 12 14" className="mx-auto block h-3.5 w-3" aria-hidden>
              <path d="M6 0V7M2 7H10L6 13Z" fill={ARROW} stroke={ARROW} strokeWidth={1.6} />
            </svg>
          )}
          <div className="flex justify-between gap-2 rounded-md bg-slate-50 px-2 py-0.5 text-sm ring-1 ring-slate-300">
            <span className="text-slate-600">{what}</span>
            <span className="text-right font-semibold text-slate-900">{is}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The electronegativity of each element once. */
export function EnList({ els }: { els: readonly El[] }) {
  return (
    <dl className="mt-1.5 flex flex-wrap gap-1.5" data-testid="en-list">
      {[...new Set(els)].map((el) => (
        <div key={el} className="flex-1 rounded-lg bg-slate-50 px-2 py-1 text-center ring-1 ring-slate-200">
          <dt className="text-xs text-slate-600">
            EN of {el} <span className="text-slate-500">({ELEMENTS[el].metal ? "metal" : "nonmetal"})</span>
          </dt>
          <dd className="text-base font-bold text-slate-900 tabular-nums">{enText(el)}</dd>
        </div>
      ))}
    </dl>
  );
}
