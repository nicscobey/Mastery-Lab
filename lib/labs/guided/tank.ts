import { seededRandom } from "../core/sim/random";

// The round tank of solution a hologram shows (shell/hologram/tank.tsx draws
// it): where its particles start, and how they stay in. In its own units,
// from its middle; a lab draws it larger. z is toward the student.

export type Spot = { x: number; y: number; z: number };
export const TANK = { r: 0.215, bottom: -0.149, top: 0.149 };

/** Places for `count` balls, none too near another. `left`: a wall on that side. `pair`: room for a second one that far to its right. */
export function scatter(count: number, seed: number, ball: number, { left = -TANK.r, pair = 0 } = {}): Spot[] {
  const random = seededRandom(seed);
  const spots: Spot[] = [];
  const reach = TANK.r - ball * 1.2;
  for (let tries = 0; spots.length < count; tries += 1) {
    const at = { x: left + ball + random() * (reach - pair - left - ball), y: TANK.bottom + 0.03 + random() * (TANK.top - TANK.bottom - 0.06), z: (random() * 2 - 1) * reach };
    if (Math.hypot(at.x + pair, at.z) > reach || Math.hypot(at.x, at.z) > reach) continue;
    // A little closer together, if it's too full for this.
    const near = ball * 3.4 * 0.998 ** tries;
    if (spots.every((o) => Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z) > near)) spots.push(at);
  }
  return spots;
}

/** Turns one back from the tank's round side. `pair`: how far to its right its other half is. */
export function keepInside(p: { x: number; z: number; vx: number; vz: number }, ball: number, pair = 0): void {
  const out = pair && p.x + pair / 2 > 0 ? p.x + pair : p.x;
  const far = Math.hypot(out, p.z);
  const over = far - (TANK.r - ball);
  if (over <= 0) return;
  const [nx, nz] = [out / far, p.z / far];
  const outward = p.vx * nx + p.vz * nz;
  p.x -= nx * over;
  p.z -= nz * over;
  if (outward > 0) [p.vx, p.vz] = [p.vx - 2 * outward * nx, p.vz - 2 * outward * nz];
}
