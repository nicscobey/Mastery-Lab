import { PLACED } from "./placed";
import type { Fold, Region } from "./region";
import { wholeArm, wholeHead, wholeLeg, wholeTrunk } from "./whole-arm";

// The female body's own proportions. Each region was written down on the male
// body, in millimeters; `to` takes a point there to the same place on the
// female body, height by height. regions.mjs uses it for the models, the app
// for everything written beside them: folds, handles, names, joints.

type V3 = [number, number, number];
export type Fit = { to: (p: V3) => V3; from: (p: V3) => V3 };

/** Straight lines between [x, y] points, held past the ends or carried on. */
const line = (pts: [number, number][], on = false) => (x: number) => {
  let i = 0; while (i < pts.length - 2 && x > pts[i + 1][0]) i += 1;
  const [[a, p], [b, q]] = [pts[i], pts[i + 1]], t = (x - a) / (b - a);
  return p + (q - p) * (on ? t : Math.min(1, Math.max(0, t)));
};
type Shape = { /** Heights: male, female. */ y: [number, number][]; /** How wide and how deep, by male height, and the shift that goes with it. */ x: [number, number][]; z: [number, number][]; cx?: [number, number][]; cz?: [number, number][]; /** A last nudge, once in place. */ then?: (p: V3) => V3 };
function fit(s: Shape): Fit {
  const y = line(s.y, true), back = line(s.y.map(([a, b]) => [b, a]), true), x = line(s.x), z = line(s.z), cx = line(s.cx ?? [[0, 0], [1, 0]]), cz = line(s.cz ?? [[0, 0], [1, 0]]);
  return {
    to: ([a, b, c]) => { const p: V3 = [a * x(b) + cx(b), y(b), c * z(b) + cz(b)]; return s.then ? s.then(p) : p; },
    from: ([a, h, c]) => { const b = back(h); return [(a - cx(b)) / x(b), b, (c - cz(b)) / z(b)]; },
  };
}

/** The fingers, spread as this hand holds them: at each height, how far each finger moves (little finger to thumb: where it is, then across, up, forward). */
const FINGERS: [number, [number, number, number, number][]][] = [
  [-100, [[-24, 0, 0, 0], [40, 0, 0, 0]]],
  [-130, [[-24, 0, 0, 1], [-8, 0, 0, 4.5], [40, 0, 0, 4.5]]],
  [-160, [[-24, 0, 0, 3], [-8, 0, 0, 6], [40, 0, 0, 6]]],
  [-178, [[-24, 0, 0, 8], [8, 0, 0, 8], [31, 14, 2, 8]]],
  [-200, [[-28, 5, 0, 10], [-15, 0, 0, 10], [-4, 3, 0, 10], [8, 8, 0, 10], [32, 31, 8, 10]]],
  [-250, [[-39, 6, 6, 10], [-23, 9, 0, 10], [-3, 16, 0, 10], [12, 27.5, 6, 11], [38, 39, 34, 11]]],
  [-290, [[-46, 6, 9, 11.5], [-24, 5, 0, 11.5], [-4, 17, 2, 11.5], [19, 29, 16, 13.5]]],
];
const spread = ([x, y, z]: V3): V3 => {
  if (y > -100) return [x, y, z];
  const at = (row: [number, number, number, number][], k: 1 | 2 | 3) => line(row.map((r) => [r[0], r[k]]))(x), by = (k: 1 | 2 | 3) => line(FINGERS.map(([h, row]) => [-h, at(row, k)] as [number, number]))(-y);
  return [x + by(1), y + by(2), z + by(3)];
};

/** Her foot points straight ahead, where his turns out, and her toes lie a little higher. */
const straight = ([x, y, z]: V3): V3 => {
  const t = Math.min(1, Math.max(0, (-184 - y) / 16)), a = -0.34 * t, [u, w] = [x - 4, z - 18];
  return [4 - 2 * t + u * Math.cos(a) + w * Math.sin(a), y + 5 * t * Math.min(1, Math.max(0, (z - 70) / 50)), 18 + w * Math.cos(a) - u * Math.sin(a)];
};

export const FITS: Record<string, Fit> = {
  abs: fit({
    y: [[752, 830], [809, 912], [958, 1027], [1008, 1077], [1164, 1233], [1300, 1365]],
    x: [[809, 1.14], [958, 1.1], [1000, 1.09], [1100, 1.02], [1200, 1]], z: [[809, 1.09], [1300, 1.09]], cz: [[809, 2], [1000, 0], [1050, 2], [1110, -11], [1164, -17], [1300, -30]],
  }),
  arm: fit({
    y: [[-134, -106], [190, 170]], x: [[-140, 0.86], [200, 0.86]], z: [[-140, 0.95], [100, 0.95], [200, 0.88]], cx: [[0, 0], [100, -15], [200, -20]],
  }),
  forearm: fit({
    y: [[-117, -132], [118, 118]], x: [[-140, 0.8], [-100, 0.8], [60, 0.84], [120, 0.84]], z: [[-130, 0.85], [0, 0.93], [120, 0.93]], then: spread,
  }),
  // Her thigh bone and shin are shorter than his, and her knees sit further out: measured on her skin and on scans of her bones.
  thigh: fit({
    y: [[-693, -652], [-621, -584], [-247, -227], [145, 129], [218, 201], [343, 308]],
    x: [[-247, 0.94], [80, 0.95], [150, 1.1]], z: [[-247, 0.94], [80, 0.97], [150, 1.09]],
    cx: [[-620, 11], [-435, 16], [-247, 12], [-115, 8], [0, 10], [145, 9.9], [340, 25]], cz: [[-600, -8], [-435, -8], [-315, 2], [-247, 8], [-115, 4], [0, 1], [150, 1.6]],
  }),
  leg: fit({
    y: [[-273, -260], [-201, -192], [173, 165], [440, 407], [640, 594]], x: [[-200, 0.92], [180, 0.94]], z: [[-200, 0.95], [180, 0.94]],
    cx: [[-200, 5], [-135, 2], [-15, -1], [105, -8], [173, -15], [440, -30]], cz: [[-200, 6], [-135, 3], [-15, 3.5], [105, 15], [173, 22], [440, 14]], then: straight,
  }),
};

/** Her spine and ribs, from her sacrum up to her neck: longer than his, measured on her skin and her collarbones. */
export const TRUNK = fit({
  y: [[905, 990], [1008, 1082], [1164, 1250], [1306, 1405], [1380, 1482], [1481, 1585]],
  x: [[905, 1.05], [1100, 0.97], [1300, 0.97], [1380, 0.95]], z: [[905, 1.09], [1300, 1.05], [1390, 0.98]], cz: [[905, 0], [1000, 0], [1050, 2], [1110, -9], [1164, -14], [1300, -20], [1380, -6], [1420, 9], [1450, 18], [1481, 27]],
});
/** Her head, all of one piece: measured on her skin, from the chin and the nose to the top and the back. */
export const HEAD = fit({ y: [[1422, 1525], [1481, 1585], [1636, 1729]], x: [[1422, 0.97], [1636, 0.97]], z: [[1422, 0.954], [1636, 0.954]], cx: [[1422, 2.7], [1636, 2.7]], cz: [[1422, 29], [1636, 29]] });

/** A region as it is on the female body. */
export function fitted(r: Region): Region {
  // Bones have only their models and where they lie: her own are in the file.
  if (r.set) return { ...r, file: `${r.file}-f`, on: (r.onArm ? wholeArm : r.id === "leg-bones" ? wholeLeg : r.id === "skull-bones" ? wholeHead : wholeTrunk)(PLACED.female) };
  const f = FITS[r.id], center = f.to(r.center), limb = r.id === "abs" ? null : PLACED.female[r.id as "arm" | "forearm" | "thigh" | "leg"];
  // A limb's model is written round its own middle; the trunk's is in the body's millimeters.
  const c: V3 = limb ? [0, 0, 0] : center;
  const height = (y: number, z = 0) => f.to([0, y, z])[1];
  const fold = (x: Fold): Fold => {
    if (x.kind === "flat") return { ...x, from: f.to(x.from), to: f.to(x.to) };
    const mid = f.to([0, r.center[1], x.middle])[2], out = f.to([0, r.center[1], x.middle + x.r])[2] - mid;
    return { ...x, middle: mid, r: out };
  };
  return {
    ...r, file: `${r.file}-f`, center: c, on: limb ? { ...limb, at: limb.at as V3 } : { at: c, tilt: 0 },
    labels: r.labels.map((l) => ({ ...l, at: f.to(l.at) })),
    layers: r.layers.map((l) => ({ ...l, fold: fold(l.fold), grip: f.to(l.grip) })),
    muscles: r.muscles.map((m) => ({ ...m, motion: { ...m.motion, turns: m.motion.turns.map((t) => ({ ...t, at: f.to(t.at), low: height(t.low), high: height(t.high) })) } })),
  };
}
