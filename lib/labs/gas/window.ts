import { seededRandom } from "../core/sim/random";
import { V_MAX, bottleVolume, type Stage } from "./gas";

// The magnified gas: balls that fly straight and bounce off the walls, faster
// when it's hotter (speed goes with the square root of the temperature, as it
// really does). Every bounce leaves a flash. They don't hit each other here,
// so the walls are what's watched. Meters, from the window's middle.

export type Particle = { x: number; y: number; vx: number; vy: number; /** Still a gas (not a drop of water). */ gas: boolean };
export type Flash = { x: number; y: number; at: number };
export type View = { t: number; particles: Particle[]; flashes: Flash[]; /** Follows the piston, balloon or can as it moves: 0 to 1 of its longest. */ size: number; heat: number };

export const RADIUS = 0.0068;
export const PER_MOLE = 24;
/** The cylinder's inside, and how far the piston goes. */
export const TUBE = { left: -0.235, bottom: -0.118, top: 0.062, longest: 0.4 };
export const BOTTLE = { half: 0.048, bottom: -0.125, shoulder: -0.02, neck: 0.017, mouth: 0.028 };
export const CAN = { half: 0.062, bottom: -0.105, top: 0.075 };
/** Drops left in the crushed can's bottom. */
export const CAN_GAS = 5;
const SPEED = 0.13;

/** How far along the stage is: the piston's place, the balloon's radius, or the can's width. */
export function sizeOf(s: Stage): number {
  if (s.scene === "cylinder") return s.V / V_MAX;
  // The bottle holds 0.50 L; what's left over fills the balloon.
  if (s.scene === "bottle") return Math.cbrt(Math.max(0.0015, bottleVolume(s.T) - 0.5) / 0.142) * 0.068;
  return s.crushed ? 0.34 : 1;
}
export const heatOf = (s: Stage) => (s.scene === "can" ? (s.crushed ? 275 : 373) : s.T);
export const countOf = (s: Stage) => (s.scene === "cylinder" ? Math.round(s.n * PER_MOLE) : 26);
/** How much of the can's width is left at height `y`: it folds in the middle. */
export function canHalf(y: number, size: number): number {
  const up = (y - CAN.bottom) / (CAN.top - CAN.bottom);
  const fold = 1 - (1 - size) * (0.55 + 0.45 * Math.sin(Math.PI * up)) - (1 - size) * 0.12 * Math.sin(up * 17);
  return CAN.half * Math.max(0.2, fold);
}
export function inside(s: Stage, size: number, x: number, y: number): boolean {
  const r = RADIUS;
  if (s.scene === "cylinder") return x > TUBE.left + r && x < TUBE.left + size * TUBE.longest - r && y > TUBE.bottom + r && y < TUBE.top - r;
  if (s.scene === "can") return y > CAN.bottom + r && y < CAN.top - r && Math.abs(x) < canHalf(y, size) - r;
  const b = BOTTLE;
  if (Math.abs(x) < b.half - r && y > b.bottom + r && y < b.shoulder - r) return true;
  if (Math.abs(x) < b.neck - r * 0.8 && y >= b.shoulder - r * 2 && y <= b.mouth + 0.012) return true;
  return Math.hypot(x, y - (b.mouth + size * 0.92)) < size - r;
}
function place(s: Stage, size: number, random: () => number): { x: number; y: number } {
  for (let i = 0; i < 400; i += 1) {
    const at = s.scene === "cylinder" ? { x: TUBE.left + random() * size * TUBE.longest, y: TUBE.bottom + random() * (TUBE.top - TUBE.bottom) } : { x: (random() - 0.5) * 0.14, y: -0.13 + random() * 0.28 };
    if (inside(s, size, at.x, at.y)) return at;
  }
  return s.scene === "cylinder" ? { x: TUBE.left + (size * TUBE.longest) / 2, y: -0.03 } : { x: 0, y: -0.06 };
}
const aim = (random: () => number) => {
  const a = random() * Math.PI * 2;
  return { vx: Math.cos(a), vy: Math.sin(a) };
};
export const speedAt = (T: number) => SPEED * Math.sqrt(T / 300);

/** The gas for a stage. `before`: it goes on from there, so the piston slides and nothing jumps. */
export function viewOf(s: Stage, before: View | null, seed = 7): View {
  const random = seededRandom(seed);
  const size = before ? before.size : sizeOf(s);
  const particles: Particle[] = before ? before.particles.slice(0, countOf(s)) : [];
  while (particles.length < countOf(s)) particles.push({ ...place(s, size, random), ...aim(random), gas: true });
  const crushed = s.scene === "can" && s.crushed;
  particles.forEach((p, i) => (p.gas = !crushed || i < CAN_GAS));
  return { t: before?.t ?? 0, particles, flashes: before?.flashes ?? [], size, heat: before ? before.heat : heatOf(s) };
}

export const FLASH = 0.35;
/** Moves everything on by `dt` seconds. */
export function step(v: View, s: Stage, dt: number, random: () => number = Math.random): void {
  v.t += dt;
  const ease = 1 - Math.exp(-dt * 2.2);
  v.size += (sizeOf(s) - v.size) * ease;
  v.heat += (heatOf(s) - v.heat) * ease;
  const speed = speedAt(v.heat);
  v.flashes = v.flashes.filter((f) => v.t - f.at < FLASH);
  v.particles.forEach((p, i) => {
    if (!p.gas) {
      // A drop: it falls, and rests on the bottom.
      const floor = CAN.bottom + RADIUS + (i % 3) * RADIUS * 1.6;
      p.y = Math.max(floor, p.y - 0.16 * dt);
      const half = canHalf(p.y, v.size) - RADIUS;
      p.x = Math.max(-half, Math.min(half, p.x));
      return;
    }
    const [x, y] = [p.x + p.vx * speed * dt, p.y + p.vy * speed * dt];
    if (inside(s, v.size, x, y)) [p.x, p.y] = [x, y];
    else {
      v.flashes.push({ x: p.x + p.vx * RADIUS, y: p.y + p.vy * RADIUS, at: v.t });
      if (inside(s, v.size, p.x, y)) p.vx = -p.vx;
      else if (inside(s, v.size, x, p.y)) p.vy = -p.vy;
      else if (inside(s, v.size, p.x, p.y)) [p.vx, p.vy] = [-p.vx, -p.vy];
      else {
        // The wall came to it: it's carried along with the wall.
        const mid = s.scene === "cylinder" ? { x: TUBE.left + (v.size * TUBE.longest) / 2, y: p.y } : { x: 0, y: s.scene === "bottle" ? Math.min(p.y, BOTTLE.mouth + v.size * 0.9) : Math.max(CAN.bottom + 0.02, Math.min(CAN.top - 0.02, p.y)) };
        for (let k = 0; k < 40 && !inside(s, v.size, p.x, p.y); k += 1) [p.x, p.y] = [p.x + (mid.x - p.x) * 0.12, p.y + (mid.y - p.y) * 0.12];
        Object.assign(p, aim(random));
      }
      if (s.scene === "bottle") {
        // A round wall sends it off at an angle.
        const [a, k] = [(random() - 0.5) * 1.1, Math.hypot(p.vx, p.vy)];
        const at = Math.atan2(p.vy, p.vx) + a;
        [p.vx, p.vy] = [Math.cos(at) * k, Math.sin(at) * k];
      }
    }
  });
}
/** Where everything ends up, without the moving (reduced motion). */
export function settled(v: View, s: Stage): View {
  const random = seededRandom(5);
  for (let i = 0; i < 200; i += 1) step(v, s, 1 / 30, random);
  return v;
}
