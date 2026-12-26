import { leftCount, piecesOf, speciesOf, isGroup, type EqId, type PieceId } from "./chem";

// Where every ball in the light is: the plan's particles on the left, and on
// the right an outline for every atom the plan says will be in the products.
// When the reaction runs, each atom goes to an outline of its own kind; what's
// left over stays, and so do empty outlines. Not to scale. Pure.
//
// Counting is the point, so from the front no atom hides another: `x` and `y`
// alone keep them apart. `z`, toward the student, is only for the round.

export type Spot = { piece: PieceId; x: number; y: number; z: number };
type Flat = Omit<Spot, "z">;
/** A ball's radius, where an ordinary atom's is 1. */
export const sizeOf = (p: PieceId) => (p === "H" ? 0.74 : isGroup(p) ? 1.42 : 1);

const polar = (d: number, deg: number) => ({ x: d * Math.cos((deg * Math.PI) / 180), y: d * Math.sin((deg * Math.PI) / 180) });
const around = (center: PieceId, piece: PieceId, degrees: readonly number[], d = 1.45): Flat[] => [{ piece: center, x: 0, y: 0 }, ...degrees.map((a) => ({ piece, ...polar(d, a) }))];
const shift = (s: Flat[], x: number, y: number) => s.map((a) => ({ ...a, x: a.x + x, y: a.y + y }));

/** Carbons in a row, with how many hydrogens each has. */
function chain(hydrogens: readonly number[]): Flat[] {
  const last = hydrogens.length - 1;
  return hydrogens.flatMap((h, i) => {
    const [x, y] = [i * 1.6, last === 0 ? 0 : i % 2 ? 0.4 : -0.4];
    const up = y > 0 ? 90 : -90;
    const out = i === 0 ? 180 : 0;
    const angles = last === 0 ? [45, 135, 225, 315] : i > 0 && i < last ? [up, -up] : h === 3 ? [90, -90, out] : h === 2 ? [out === 0 ? 50 : 130, out === 0 ? -50 : -130] : [out];
    return shift(around("C", "H", angles.slice(0, h), 1.5), x, y);
  });
}
const RING = [0, 60, 120, 180, 240, 300];
const DRAWN: Record<string, Flat[]> = {
  H2O: around("O", "H", [-38, 218], 1.4),
  H2S: around("S", "H", [-44, 224], 1.4),
  H2O2: [{ piece: "O", x: -0.75, y: 0 }, { piece: "O", x: 0.75, y: 0 }, { piece: "H", x: -1.6, y: 1.1 }, { piece: "H", x: 1.6, y: -1.1 }],
  CO2: around("C", "O", [0, 180], 1.55),
  SO2: around("S", "O", [-30, 210], 1.55),
  NO2: around("N", "O", [-23, 203], 1.55),
  SO3: around("S", "O", [90, 210, 330], 1.55),
  NH3: around("N", "H", [-90, 20, 160], 1.4),
  PCl3: around("P", "Cl", [-90, 20, 160], 1.7),
  NF3: around("N", "F", [-90, 20, 160], 1.6),
  KClO3: [...around("Cl", "O", [90, -30, 210], 1.55), { piece: "K", x: -2.5, y: 0.6 }],
  "Mg(OH)2": [...around("Mg", "O", [0, 180], 1.8), { piece: "H", x: 2.7, y: 1 }, { piece: "H", x: -2.7, y: 1 }],
  "Fe(OH)3": [...around("Fe", "O", [90, 210, 330], 1.8), ...[90, 210, 330].map((a) => ({ piece: "H" as const, ...polar(3.2, a) }))],
  NaOH: [{ piece: "Na", x: -1.8, y: 0 }, { piece: "O", x: 0, y: 0 }, { piece: "H", x: 1.3, y: 0.5 }],
  H2SO4: around("SO4", "H", [20, 160], 1.8),
  C3H8: chain([3, 2, 3]),
  C3H4: chain([3, 0, 1]),
  C2H4: chain([2, 2]),
  C2H6: chain([3, 3]),
  CH4: chain([4]),
  C4H8: chain([2, 1, 2, 3]),
  C4H6: chain([2, 1, 1, 2]),
  C5H8: [...chain([2, 0, 1, 2]), ...shift(around("C", "H", [0, 90, 180], 1.5), 1.6, 2.05)],
  C6H12: RING.flatMap((a) => [{ piece: "C" as const, ...polar(1.75, a) }, { piece: "H" as const, ...polar(3, a - 15) }, { piece: "H" as const, ...polar(3, a + 15) }]),
};
/** Two rows, side by side, with unlike pieces next to each other where they can be. */
function cluster(pieces: PieceId[]): Flat[] {
  const kinds = [...new Set(pieces)].sort((a, b) => pieces.filter((p) => p === b).length - pieces.filter((p) => p === a).length);
  const left = kinds.map((k) => pieces.filter((p) => p === k));
  const mixed: PieceId[] = [];
  while (left.some((l) => l.length)) for (const l of left) if (l.length) mixed.push(l.pop()!);
  const step = Math.max(...pieces.map(sizeOf));
  if (mixed.length === 2) return mixed.map((piece, i) => ({ piece, x: (i - 0.5) * 0.9 * (sizeOf(mixed[0]) + sizeOf(mixed[1])), y: 0 }));
  return mixed.map((piece, i) => ({ piece, x: i * step, y: i % 2 ? 0.82 * step : -0.82 * step }));
}
export type Shape = { spots: Spot[]; w: number; h: number };
const shapes = new Map<string, Shape>();
/** One particle, middled on 0, and how much room it takes (in ball radii). */
export function shapeOf(formula: string): Shape {
  const known = shapes.get(formula);
  if (known) return known;
  const raw = DRAWN[formula] ?? cluster(piecesOf(formula));
  const edge = (k: "x" | "y", s: 1 | -1) => s * Math.max(...raw.map((a) => s * a[k] + sizeOf(a.piece)));
  const [l, r, b, t] = [edge("x", -1), edge("x", 1), edge("y", -1), edge("y", 1)];
  // Hydrogens toward the student and away by turns, and heavier ones a little.
  const turns = new Map<PieceId, number>();
  const depth = (p: PieceId) => {
    const i = turns.get(p) ?? 0;
    turns.set(p, i + 1);
    return raw.length < 3 ? 0 : (i % 2 ? -1 : 1) * (p === "H" ? 0.85 : 0.4);
  };
  const made = { spots: shift(raw, -(l + r) / 2, -(b + t) / 2).map((a) => ({ ...a, z: depth(a.piece) })), w: r - l, h: t - b };
  shapes.set(formula, made);
  return made;
}

// ---------------------------------------------------------------- the plan

/** Half the light: each side has this much room, in meters, from the light's middle. */
export const ROOM = { near: 0.03, far: 0.3, bottom: -0.172, top: 0.112 };
/** Where the captions go: "2 Mg", "+", "→". */
export const CAPTION_Y = 0.152;
export const BIGGEST = 0.04;
const GAP = 0.55;
/** The two sides bend round the student, as the displays over them do. */
export const bend = (x: number) => x * x * 0.55;

/** `key`: which substance, which one of them, and which atom in it: "0-2-1". */
export type Ball = { key: string; piece: PieceId; x: number; y: number; z: number; /** Which outline it goes to. Null: nowhere to go. */ to: number | null };
export type Outline = { key: string; piece: PieceId; x: number; y: number; z: number; filled: boolean };
export type Layout = {
  r: number;
  balls: Ball[];
  outlines: Outline[];
  /** The middle of each substance's space. */
  columns: number[];
  pluses: number[];
};

type Cell = { from: number; w: number; cols: number };
/** The space each of one side's substances gets, at ball radius `r`. Null: they don't fit. */
function cells(list: readonly { shape: Shape; n: number }[], r: number): { w: number; cols: number }[] | null {
  const height = ROOM.top - ROOM.bottom;
  const out = list.map(({ shape, n }) => {
    const rows = Math.floor(height / ((shape.h + GAP) * r));
    const cols = rows < 1 ? Infinity : Math.ceil(n / rows);
    return { w: cols * (shape.w + GAP) * r, cols };
  });
  const total = out.reduce((s, c) => s + c.w, 0) + (list.length - 1) * 0.016;
  return total <= ROOM.far - ROOM.near ? out : null;
}
export function layoutOf(id: EqId, n: readonly number[]): Layout {
  const split = leftCount(id);
  const all = speciesOf(id).map((s, i) => ({ shape: shapeOf(s.formula), n: n[i] }));
  const sides = [all.slice(0, split), all.slice(split)];
  let r = BIGGEST;
  let fit = sides.map((s) => cells(s, r));
  while (fit.some((f) => !f)) {
    r *= 0.97;
    fit = sides.map((s) => cells(s, r));
  }
  const columns: number[] = [];
  const pluses: number[] = [];
  const placed: Spot[][] = [[], []];
  const keys: string[][] = [[], []];
  sides.forEach((list, side) => {
    const room = ROOM.far - ROOM.near;
    const spare = (room - fit[side]!.reduce((s, c) => s + c.w, 0)) / list.length;
    let x = side === 0 ? -ROOM.far : ROOM.near;
    list.forEach(({ shape, n: count }, i) => {
      const cell: Cell = { from: x, w: fit[side]![i].w + spare, cols: fit[side]![i].cols };
      // Use the width there is, up to about as wide as it's tall.
      const most = Math.floor((cell.w - 0.008) / ((shape.w + GAP) * r));
      const cols = Math.max(cell.cols, Math.min(most, Math.ceil(Math.sqrt(count))), 1);
      const rows = Math.ceil(count / cols);
      const [dx, dy] = [(shape.w + GAP) * r, (shape.h + GAP) * r];
      const middle = cell.from + cell.w / 2;
      const midY = (ROOM.top + ROOM.bottom) / 2;
      columns.push(middle);
      if (i > 0) pluses.push(cell.from);
      for (let k = 0; k < count; k += 1) {
        const row = Math.floor(k / cols);
        const inRow = row === rows - 1 ? count - row * cols : cols;
        const [cx, cy] = [middle + ((k % cols) - (inRow - 1) / 2) * dx, midY + ((rows - 1) / 2 - row) * dy];
        shape.spots.forEach((s, j) => {
          placed[side].push({ piece: s.piece, x: cx + s.x * r, y: cy + s.y * r, z: bend(cx) + s.z * r });
          keys[side].push(`${side ? split + i : i}-${k}-${j}`);
        });
      }
      x += cell.w;
    });
  });
  const outlines: Outline[] = placed[1].map((s, i) => ({ key: keys[1][i], ...s, filled: false }));
  const balls = placed[0].map((s, i): Ball => {
    const to = outlines.findIndex((o) => o.piece === s.piece && !o.filled);
    if (to >= 0) outlines[to].filled = true;
    return { key: keys[0][i], ...s, to: to < 0 ? null : to };
  });
  return { r, balls, outlines, columns, pluses };
}
