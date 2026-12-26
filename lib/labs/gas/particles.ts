import { seededRandom } from "../core/sim/random";
import { V_MAX, bottleVolume, type Stage } from "./gas";

// The gas in the hologram table's light: balls that fly straight and bounce
// off the walls, faster when it's hotter (speed goes with the square root of
// the temperature, as it really does). Every bounce leaves a flash. They
// don't hit each other here, so the walls are what's watched. Meters, from
// the middle of the container's floor.

export type Spot = { x: number; y: number; z: number };
export type Particle = Spot & { vx: number; vy: number; vz: number; /** Still a gas (not a drop of water). */ gas: boolean; /** Meters since it last hit something: its streak is no longer than that. */ ran: number };
export type Flash = Spot & { at: number };
export type View = { t: number; particles: Particle[]; flashes: Flash[]; /** Follows the piston, balloon or can as it moves: 0 to 1 of its longest. */ size: number; heat: number };

export const RADIUS = 0.0108;
export const PER_MOLE = 24;
/** The cylinder's inside, and how high the piston goes. */
export const CYLINDER = { r: 0.182, tallest: 0.36 };
export const BOTTLE = { r: 0.098, shoulder: 0.15, neck: 0.037, mouth: 0.198 };
/** The balloon's radius, when it's the fullest. */
const BALLOON = 0.098;
export const CAN = { r: 0.112, tall: 0.31 };
/** Particles still a gas in the crushed can. */
export const CAN_GAS = 5;
const SPEED = 0.23;

/** How far along the stage is: the piston's place, the balloon's radius, or the can's width. */
export function sizeOf(s: Stage): number {
  if (s.scene === "cylinder") return s.V / V_MAX;
  // The bottle holds 0.50 L; what's left over fills the balloon.
  if (s.scene === "bottle") return Math.cbrt(Math.max(0.0015, bottleVolume(s.T) - 0.5) / 0.142) * BALLOON;
  return s.crushed ? 0.34 : 1;
}
export const heatOf = (s: Stage) => (s.scene === "can" ? (s.crushed ? 275 : 373) : s.T);
export const countOf = (s: Stage) => (s.scene === "cylinder" ? Math.round(s.n * PER_MOLE) : 26);
export const pistonAt = (size: number) => size * CYLINDER.tallest;
/** The balloon's middle, for its radius. */
export const balloonAt = (size: number) => BOTTLE.mouth + size * 0.92;
/** The can's radius at height `y`, `angle` round it: it folds in the middle, in three creases. */
export function canRadius(y: number, size: number, angle: number): number {
  const up = Math.min(1, Math.max(0, y / CAN.tall));
  const fold = (0.5 + 0.45 * Math.sin(Math.PI * up) + 0.13 * Math.sin(up * 17)) * (1 + 0.32 * Math.cos(3 * angle + up * 4));
  return CAN.r * Math.max(0.24, 1 - (1 - size) * fold);
}
export function inside(s: Stage, size: number, { x, y, z }: Spot): boolean {
  const r = RADIUS;
  const out = Math.hypot(x, z);
  if (s.scene === "cylinder") return out < CYLINDER.r - r && y > r && y < pistonAt(size) - r;
  if (s.scene === "can") return y > r && y < CAN.tall - r && out < canRadius(y, size, Math.atan2(z, x)) - r;
  const b = BOTTLE;
  if (out < b.r - r && y > r && y < b.shoulder - r) return true;
  if (out < b.neck - r * 0.8 && y >= b.shoulder - r * 2 && y <= b.mouth + 0.014) return true;
  return Math.hypot(x, y - balloonAt(size), z) < size - r;
}
function place(s: Stage, size: number, random: () => number): Spot {
  const [wide, tall] = s.scene === "cylinder" ? [CYLINDER.r, pistonAt(size)] : s.scene === "can" ? [CAN.r, CAN.tall] : [BALLOON, balloonAt(size) + size];
  for (let i = 0; i < 600; i += 1) {
    const at = { x: (random() * 2 - 1) * wide, y: random() * tall, z: (random() * 2 - 1) * wide };
    if (inside(s, size, at)) return at;
  }
  return { x: 0, y: s.scene === "cylinder" ? pistonAt(size) / 2 : 0.05, z: 0 };
}
/** Any direction, as likely as any other. */
function aim(random: () => number) {
  const up = random() * 2 - 1;
  const a = random() * Math.PI * 2;
  const flat = Math.sqrt(1 - up * up);
  return { vx: Math.cos(a) * flat, vy: up, vz: Math.sin(a) * flat };
}
export const speedAt = (T: number) => SPEED * Math.sqrt(T / 300);

/** The gas for a stage. `before`: it goes on from there, so the piston slides and nothing jumps. */
export function viewOf(s: Stage, before: View | null, seed = 7): View {
  const random = seededRandom(seed);
  const size = before ? before.size : sizeOf(s);
  const particles: Particle[] = before ? before.particles.slice(0, countOf(s)) : [];
  // More gas comes in at the middle of the floor.
  while (particles.length < countOf(s)) particles.push({ ...(before ? { x: 0, y: RADIUS * 1.5, z: 0 } : place(s, size, random)), ...aim(random), gas: true, ran: before ? 0 : 1 });
  const crushed = s.scene === "can" && s.crushed;
  particles.forEach((p, i) => (p.gas = !crushed || i < CAN_GAS));
  return { t: before?.t ?? 0, particles, flashes: before?.flashes ?? [], size, heat: before ? before.heat : heatOf(s) };
}

/** Turns it back from a round wall. */
function offTheSide(p: Particle) {
  const out = Math.hypot(p.x, p.z) || 1;
  const [nx, nz] = [p.x / out, p.z / out];
  const outward = p.vx * nx + p.vz * nz;
  // In a crease it can meet a wall on its way in.
  if (outward <= 0) [p.vx, p.vy, p.vz] = [-p.vx, -p.vy, -p.vz];
  else [p.vx, p.vz] = [p.vx - 2 * outward * nx, p.vz - 2 * outward * nz];
}
/** Puts one that the wall has come to, or passed, back inside. */
function bringIn(p: Particle, s: Stage, size: number) {
  const y = s.scene === "cylinder" ? Math.min(p.y, pistonAt(size) / 2) : s.scene === "bottle" ? Math.min(p.y, balloonAt(size)) : Math.max(0.03, Math.min(CAN.tall - 0.03, p.y));
  for (let k = 0; k < 40 && !inside(s, size, p); k += 1) [p.x, p.y, p.z] = [p.x * 0.88, p.y + (y - p.y) * 0.12, p.z * 0.88];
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
      p.y = Math.max(RADIUS * (1 + (i % 3) * 1.6), p.y - 0.26 * dt);
      const out = Math.hypot(p.x, p.z);
      const most = canRadius(p.y, v.size, Math.atan2(p.z, p.x)) - RADIUS;
      if (out > most) [p.x, p.z] = [(p.x * most) / out, (p.z * most) / out];
      return;
    }
    const to = { x: p.x + p.vx * speed * dt, y: p.y + p.vy * speed * dt, z: p.z + p.vz * speed * dt };
    if (inside(s, v.size, to)) return void Object.assign(p, to, { ran: p.ran + speed * dt });
    p.ran = 0;
    v.flashes.push({ x: p.x + p.vx * RADIUS, y: p.y + p.vy * RADIUS, z: p.z + p.vz * RADIUS, at: v.t });
    if (inside(s, v.size, { ...to, y: p.y })) p.vy = -p.vy;
    else if (inside(s, v.size, { ...p, y: to.y })) offTheSide(p);
    else if (inside(s, v.size, p)) [p.vx, p.vy, p.vz] = [-p.vx, -p.vy, -p.vz];
    else {
      bringIn(p, s, v.size);
      Object.assign(p, aim(random));
    }
    if (s.scene === "bottle") {
      // A round wall sends it off at an angle.
      const a = aim(random);
      const [x, y, z] = [p.vx + a.vx * 0.5, p.vy + a.vy * 0.5, p.vz + a.vz * 0.5];
      const long = Math.hypot(x, y, z) || 1;
      [p.vx, p.vy, p.vz] = [x / long, y / long, z / long];
    }
  });
}
/** Where everything ends up, without the moving (reduced motion). */
export function settled(v: View, s: Stage): View {
  const random = seededRandom(5);
  for (let i = 0; i < 200; i += 1) step(v, s, 1 / 30, random);
  return v;
}
