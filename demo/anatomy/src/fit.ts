import type { Fold, Region } from "./regions";

// The female body's own proportions. Each region was written down on the male
// body, in millimeters; `to` takes a point there to the same place on the
// female body, height by height. regions.mjs uses it for the models, the app
// for everything written beside them: folds, handles, names, joints.

type V3 = [number, number, number];
export type Fit = { /** Where the region is on this body (as Region["on"]). */ on: { at: V3; tilt: number; pitch: number }; to: (p: V3) => V3; from: (p: V3) => V3 };

/** Straight lines between [x, y] points, held past the ends or carried on. */
const line = (pts: [number, number][], on = false) => (x: number) => {
  let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i += 1;
  const [[a, p], [b, q]] = [pts[i], pts[i + 1]], t = (x - a) / (b - a);
  return p + (q - p) * (on ? t : Math.min(1, Math.max(0, t)));
};
type Shape = { /** Heights: male, female. */ y: [number, number][]; /** How wide and how deep, by male height, and the shift that goes with it. */ x: [number, number][]; z: [number, number][]; cx?: [number, number][]; cz?: [number, number][]; /** A last nudge, once in place. */ then?: (p: V3) => V3 };
function fit(on: Fit["on"], s: Shape): Fit {
  const y = line(s.y, true), back = line(s.y.map(([a, b]) => [b, a]), true), x = line(s.x), z = line(s.z), cx = line(s.cx ?? [[0, 0], [1, 0]]), cz = line(s.cz ?? [[0, 0], [1, 0]]);
  return {
    on,
    to: ([a, b, c]) => { const p: V3 = [a * x(b) + cx(b), y(b), c * z(b) + cz(b)]; return s.then ? s.then(p) : p; },
    from: ([a, h, c]) => { const b = back(h); return [(a - cx(b)) / x(b), b, (c - cz(b)) / z(b)]; },
  };
}

/** The fingers, spread as this hand holds them: at each height, how far each finger moves (little finger to thumb: where it is, then across, up, forward). */
const FINGERS: [number, [number, number, number, number][]][] = [
  [-160, [[-24, 0, 0, 0], [40, 0, 0, 0]]],
  [-178, [[-24, 0, 0, 4], [8, 0, 0, 6], [31, 14, 2, 10]]],
  [-200, [[-28, 5, 0, 5], [-15, 0, 0, 10], [-4, 3, 0, 11], [8, 8, 0, 12], [32, 31, 8, 36]]],
  [-250, [[-39, 6, 6, -2], [-23, 9, 0, 4], [-3, 16, 0, 9], [12, 29, 6, 14], [38, 39, 34, 30]]],
  [-290, [[-46, 6, 9, -8], [-24, 5, 0, -8], [-4, 17, 2, 3], [19, 29, 16, 13]]],
];
const spread = ([x, y, z]: V3): V3 => {
  if (y > -160) return [x, y, z];
  const at = (row: [number, number, number, number][], k: 1 | 2 | 3) => line(row.map((r) => [r[0], r[k]]))(x), by = (k: 1 | 2 | 3) => line(FINGERS.map(([h, row]) => [-h, at(row, k)] as [number, number]))(-y);
  return [x + by(1), y + by(2), z + by(3)];
};

export const FITS: Record<string, Fit> = {
  abs: fit({ at: [0, 1069, 130], tilt: 0, pitch: 0 }, {
    y: [[752, 830], [809, 912], [958, 1027], [1008, 1077], [1164, 1233], [1300, 1365]],
    x: [[809, 1.14], [958, 1.1], [1000, 1.09], [1100, 1.02], [1200, 1]], z: [[809, 1.09], [1300, 1.09]], cz: [[809, 2], [1000, 0], [1050, 2], [1110, -11], [1164, -17], [1300, -30]],
  }),
  arm: fit({ at: [219, 1286, 74], tilt: 0.2, pitch: 0.06 }, {
    y: [[-134, -106], [190, 170]], x: [[-140, 0.86], [200, 0.86]], z: [[-140, 0.95], [100, 0.95], [200, 0.88]], cx: [[0, 0], [100, -15], [200, -20]],
  }),
  forearm: fit({ at: [300, 1078, 98], tilt: 0.5, pitch: 0.12 }, {
    y: [[-117, -132], [118, 118]], x: [[-140, 0.8], [-100, 0.8], [60, 0.84], [120, 0.84]], z: [[-130, 0.85], [0, 0.93], [120, 0.93]], then: spread,
  }),
};

/** A region as it is on the female body. */
export function fitted(r: Region): Region {
  const f = FITS[r.id], center = f.to(r.center), limb = r.on.tilt !== 0;
  // A limb's model is written round its own middle; the trunk's is in the body's millimeters.
  const c: V3 = limb ? [0, 0, 0] : center;
  const height = (y: number, z = 0) => f.to([0, y, z])[1];
  const fold = (x: Fold): Fold => {
    if (x.kind === "flat") return { ...x, from: f.to(x.from), to: f.to(x.to) };
    const mid = f.to([0, r.center[1], x.middle])[2], out = f.to([0, r.center[1], x.middle + x.r])[2] - mid;
    return { ...x, middle: mid, r: out };
  };
  return {
    ...r, file: `${r.file}-f`, center: c, on: f.on.tilt ? f.on : { at: c, tilt: 0 },
    labels: r.labels.map((l) => ({ ...l, at: f.to(l.at) })),
    layers: r.layers.map((l) => ({ ...l, fold: fold(l.fold), grip: f.to(l.grip) })),
    muscles: r.muscles.map((m) => ({ ...m, motion: { ...m.motion, turns: m.motion.turns.map((t) => ({ ...t, at: f.to(t.at), low: height(t.low), high: height(t.high) })) } })),
  };
}
