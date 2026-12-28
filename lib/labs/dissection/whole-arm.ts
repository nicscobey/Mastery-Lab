import type { PLACED } from "./placed";

// Where a whole arm lies, from the shoulder blade to the fingertips, for the
// bones of the arm: a line from the top of the upper arm to the hand, between
// the two halves in placed.ts. demo/anatomy/bones.mjs and the app both use it.

type V3 = [number, number, number];
type Limb = { at: number[]; tilt: number; pitch: number };
/** A point in a limb's own upright frame, in the body's millimeters (as limb() in regions.mjs). */
export const fromLimb = (l: Limb, [x, y, z]: V3): V3 => {
  const c = Math.cos(l.tilt), s = Math.sin(l.tilt), C = Math.cos(l.pitch), S = Math.sin(l.pitch), v = y * C + z * S;
  return [x * c - v * s + l.at[0], v * c + x * s + l.at[1], z * C - y * S + l.at[2]];
};
export const toLimb = (l: Limb, [x, y, z]: V3): V3 => {
  const c = Math.cos(l.tilt), s = Math.sin(l.tilt), C = Math.cos(l.pitch), S = Math.sin(l.pitch), a = x - l.at[0], b = y - l.at[1], d = z - l.at[2], v = b * c - a * s;
  return [a * c + b * s, v * C - d * S, v * S + d * C];
};
export function wholeArm(p: (typeof PLACED)["male"]): { at: V3; tilt: number; pitch: number } {
  const top = fromLimb(p.arm, [-20, 190, 0]), low = fromLimb(p.forearm, [0, -300, 0]), d = top.map((v, i) => v - low[i]), long = Math.hypot(...d);
  return { at: top.map((v, i) => (v + low[i]) / 2) as V3, tilt: Math.atan2(-d[0], d[1]), pitch: Math.asin(-d[2] / long) };
}
