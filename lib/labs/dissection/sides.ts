// The 26 ways to look at a bone: from each side, edge and corner of a box
// round it. The packed models say where each key part is seen from each of
// them (demo/anatomy/sides.mjs), and the labels point there.

export type V3 = [number, number, number];
/** Which way the student is, one long, in the model's own directions. */
export const SIDES: V3[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): V3 => [x, y, z]))).filter((d) => d.some(Boolean)).map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });
/** The nearest of them; the one before stays until another is clearly nearer, so a label doesn't flicker. */
export function sideOf(d: V3, before = -1) {
  const dot = (i: number) => SIDES[i][0] * d[0] + SIDES[i][1] * d[1] + SIDES[i][2] * d[2];
  let best = 0;
  for (let i = 1; i < SIDES.length; i += 1) if (dot(i) > dot(best)) best = i;
  return before >= 0 && dot(best) - dot(before) < 0.03 ? before : best;
}
