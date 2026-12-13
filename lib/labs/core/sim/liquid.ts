// Liquid in a container (docs/labs/lab-framework.md §10): volume ↔ level
// for any round container described by its inside wall, and the level in a
// straight tube (a burette, a graduated cylinder). Pure numbers in meters
// and mL; the 3D models draw what these return.

/** Inside wall as (radius, height) pairs, bottom to top, in meters. The first point's height is the floor. */
export type WallProfile = readonly (readonly [number, number])[];

/** Inner radius at height y, linear between the profile's points; 0 below the floor, the last radius above the top point. */
export function radiusAt(wall: WallProfile, y: number): number {
  if (y <= wall[0][1]) return 0;
  for (let i = 1; i < wall.length; i += 1) {
    const [r0, y0] = wall[i - 1];
    const [r1, y1] = wall[i];
    if (y <= y1) return y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return wall[wall.length - 1][0];
}

export type Container = {
  wall: WallProfile;
  /** Height of the floor (the first wall point). */
  floor: number;
  /** Height of the rim: the level can't go higher. */
  rim: number;
  /** Cumulative volume (m³) at each step above the floor. */
  table: number[];
  step: number;
};

/** A container from its inside wall and rim, with a volume table in `step` slices (0.1 mm by default). */
export function container(wall: WallProfile, rim: number, step = 0.0001): Container {
  const floor = wall[0][1];
  const table = [0];
  let v = 0;
  for (let y = floor; y < rim; y += step) {
    const r = radiusAt(wall, y + step / 2);
    v += Math.PI * r * r * step;
    table.push(v);
  }
  return { wall, floor, rim, table, step };
}

/** Height of the liquid surface for a volume (mL); the rim when it's full or more. */
export function levelFor(c: Container, volumeML: number): number {
  const target = Math.max(0, volumeML) * 1e-6;
  const { table, step } = c;
  let lo = 0;
  let hi = table.length - 1;
  if (target >= table[hi]) return c.rim;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid] < target) lo = mid;
    else hi = mid;
  }
  const frac = (target - table[lo]) / (table[hi] - table[lo] || 1);
  return c.floor + (lo + frac) * step;
}

/** Volume (mL) below a height: the inverse of levelFor. */
export function volumeBelow(c: Container, y: number): number {
  const position = Math.min(c.table.length - 1, Math.max(0, (y - c.floor) / c.step));
  const i = Math.min(c.table.length - 2, Math.floor(position));
  if (i < 0) return 0;
  const v = c.table[i] + (c.table[i + 1] - c.table[i]) * (position - i);
  return v * 1e6;
}

/** Length of a straight tube (meters) that holds one mL. */
export function lengthPerML(innerRadius: number): number {
  return 1e-6 / (Math.PI * innerRadius ** 2);
}

/**
 * A graduated tube's scale: the height of the meniscus bottom for a scale
 * reading. `zeroY` is the 0 mark; `down` scales (a burette) read more as the
 * level falls, `up` scales (a cylinder) read more as it rises. The reading
 * is clamped to [min, max].
 */
export function meniscusAt(scale: { zeroY: number; perML: number; direction: "down" | "up"; min: number; max: number }, readingML: number): number {
  const clamped = Math.min(scale.max, Math.max(scale.min, readingML));
  return scale.zeroY + (scale.direction === "down" ? -1 : 1) * clamped * scale.perML;
}
