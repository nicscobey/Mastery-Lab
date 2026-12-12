// Real-world dimensions (meters) and glassware profiles for the 3D lab.
// The bench top is y = 0; the burette and flask are centered on x = z = 0.

import { BURETTE_CAPACITY_ML } from "@/lib/labs/titration/constants";

// ---------------------------------------------------------------- bench

export const BASE_PLATE = { x: 0.02, z: -0.03, w: 0.2, d: 0.26, h: 0.01 };
export const TILE = { size: 0.15, h: 0.007 };
/** Top of the white tile: where the flask stands. */
export const TILE_TOP = BASE_PLATE.h + TILE.h;
export const ROD = { x: 0.09, z: -0.12, r: 0.0065, h: 0.92 };

// ---------------------------------------------------------------- burette
// Class A 50 mL burette: 11.0 mm bore, so 1 mL ≈ 10.5 mm of tube.

export const BURETTE = {
  rInner: 0.0055,
  rOuter: 0.0068,
  /** y of the 50.00 mL line. */
  y50: 0.262,
  /** Tube continues below the 50 mL line, then tapers to the stopcock. */
  tubeBottom: 0.242,
  taperBottom: 0.232,
  stopcockY: 0.218,
  stemBottom: 0.204,
  /** Tip end, about 1 cm inside the flask neck. */
  tipY: 0.152,
};
export const ML_LENGTH = 1e-6 / (Math.PI * BURETTE.rInner ** 2);
/** y of the 0.00 mL line. */
export const BURETTE_Y0 = BURETTE.y50 + BURETTE_CAPACITY_ML * ML_LENGTH;
export const BURETTE_TOP = BURETTE_Y0 + 0.045;

/** y of the bottom of the meniscus for a burette reading (mL). Negative readings are above the 0.00 line (just after filling). */
export function meniscusY(readingML: number): number {
  const clamped = Math.min(BURETTE_CAPACITY_ML, Math.max(-3, readingML));
  return BURETTE_Y0 - clamped * ML_LENGTH;
}

// ---------------------------------------------------------------- flask
// 250 mL Erlenmeyer: 85 mm base, 146 mm tall, 34 mm neck. Profiles are
// (radius, height above the tile) pairs, bottom to top.

export const FLASK_OUTER: [number, number][] = [
  [0, 0],
  [0.036, 0],
  [0.0412, 0.0018],
  [0.0425, 0.006],
  [0.0423, 0.011],
  [0.0178, 0.111],
  [0.017, 0.118],
  [0.017, 0.139],
  [0.0193, 0.1405],
  [0.0196, 0.1445],
  [0.0186, 0.146],
  [0.0156, 0.146],
];
/** Inside wall, bottom to top (1.5 mm glass). */
export const FLASK_INNER: [number, number][] = [
  [0, 0.0025],
  [0.0355, 0.0025],
  [0.0398, 0.0042],
  [0.0409, 0.0075],
  [0.0408, 0.0115],
  [0.0163, 0.1105],
  [0.0155, 0.118],
  [0.0155, 0.1455],
];
export const FLASK_RIM_Y = 0.146;

/** Closed outline (outer up, inner down) for a LatheGeometry with real wall thickness. */
export function flaskShellProfile(): [number, number][] {
  return [...FLASK_OUTER, ...[...FLASK_INNER].reverse()];
}

/** Inner radius of the flask at height y above the tile. */
export function flaskInnerRadius(y: number): number {
  const pts = FLASK_INNER;
  if (y <= pts[0][1]) return 0;
  for (let i = 1; i < pts.length; i += 1) {
    const [r0, y0] = pts[i - 1];
    const [r1, y1] = pts[i];
    if (y <= y1) return y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return pts[pts.length - 1][0];
}

// Cumulative volume table (0.1 mm steps) for volume → liquid height.
const STEP = 0.0001;
const FLASK_FLOOR = FLASK_INNER[0][1];
const volumeTable: number[] = (() => {
  const table = [0];
  let v = 0;
  for (let y = FLASK_FLOOR; y < FLASK_RIM_Y; y += STEP) {
    const r = flaskInnerRadius(y + STEP / 2);
    v += Math.PI * r * r * STEP;
    table.push(v);
  }
  return table;
})();

/** Height of the liquid surface above the tile for a volume (mL). */
export function flaskLiquidTop(volumeML: number): number {
  const target = Math.max(0, volumeML) * 1e-6;
  let lo = 0;
  let hi = volumeTable.length - 1;
  if (target >= volumeTable[hi]) return FLASK_RIM_Y;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (volumeTable[mid] < target) lo = mid;
    else hi = mid;
  }
  const frac = (target - volumeTable[lo]) / (volumeTable[hi] - volumeTable[lo] || 1);
  return FLASK_FLOOR + (lo + frac) * STEP;
}

/** Lathe outline of the liquid: follows the inside wall up to `top`, then (if `cap`) a flat surface. */
export function flaskLiquidProfile(top: number, inset = 0.0003, cap = true): [number, number][] {
  const pts: [number, number][] = [[0, FLASK_FLOOR + inset]];
  const samples = 24;
  for (let i = 0; i <= samples; i += 1) {
    const y = FLASK_FLOOR + inset + ((top - FLASK_FLOOR - inset) * i) / samples;
    pts.push([Math.max(0, flaskInnerRadius(y) - inset), y]);
  }
  if (cap) pts.push([0, top]);
  return pts;
}
