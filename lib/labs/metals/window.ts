import { seededRandom } from "../core/sim/random";
import { chargeOf, elementOf, react, solutionOf, type PartId, type Reaction } from "./chem";
import type { Stage } from "./stage";

// The magnified view: a strip of metal atoms with the solution's ions
// drifting beside it. When it reacts, an ion comes to the surface, electrons
// cross over to it, and the two trade places: the ion becomes an atom and
// stays, and the metal atom becomes an ion and leaves. Halogens have no
// strip: a pair of atoms takes the electrons from two ions. Meters, from the
// window's middle. Not to scale, and the water isn't drawn.

export type Particle = {
  key: number;
  id: PartId;
  /** Has its charge now. */
  charged: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Held here (in the strip, or on its way to trade electrons). */
  place: { x: number; y: number } | null;
  /** Moves with this one: the other half of H₂ or Cl₂. */
  tied: number | null;
};
/** One hand-over of electrons. */
export type Trade = { at: number; givers: number[]; takers: number[]; /** Electrons each giver gives. */ gives: number; done: boolean };
export type View = { t: number; particles: Particle[]; trades: Trade[] };

export const ZONE = { left: -0.262, right: 0.163, bottom: -0.149, top: 0.149 };
export const RADIUS = 0.022;
export const GAP = 0.047;
const COLUMNS = 3;
const ROWS = 6;
const stripX = (column: number) => ZONE.left + RADIUS + 0.002 + column * GAP;
const stripY = (row: number) => ZONE.bottom + 0.03 + row * GAP;
/** The strip's face, where the solution begins. */
export const FACE = stripX(COLUMNS - 1) + RADIUS;
/** Seconds: first trade, then one after another; how long an ion takes to arrive, and the electrons to cross. */
const START = 0.8;
const EACH = 2.7;
export const ARRIVE = 1.1;
export const CROSS = 1.4;
const PAIR = RADIUS * 0.82;

function scatter(count: number, left: number, seed: number): { x: number; y: number }[] {
  const random = seededRandom(seed);
  const cols = left > -0.2 ? 4 : 6;
  const rows = 4;
  const spots = Array.from({ length: cols * rows }, (_, i) => i);
  for (let i = spots.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const w = (ZONE.right - left - 0.07) / (cols - 1);
  const h = (ZONE.top - ZONE.bottom - 0.07) / (rows - 1);
  return Array.from({ length: count }, (_, i) => ({ x: left + 0.035 + (spots[i % spots.length] % cols) * w, y: ZONE.bottom + 0.035 + Math.floor(spots[i % spots.length] / cols) * h }));
}
/** How many times over the balanced equation is drawn. */
export function setsOf(r: Reaction): number {
  const ions = r.n[1] * (r.solution.cations + r.solution.anions);
  const given = elementOf(r.element).kind === "halogen" ? r.n[0] * 2 : 0;
  return Math.max(1, Math.min(3, Math.floor(12 / (ions + given))));
}

export function viewOf(stage: Stage, before: View | null): View {
  const s = solutionOf(stage.solution);
  const r = stage.element ? react(stage.element, stage.solution) : null;
  const k = r ? setsOf(r) * r.n[1] : Math.max(2, Math.min(4, Math.floor(9 / (s.cations + s.anions))));
  const isHalogen = r !== null && elementOf(r.element).kind === "halogen";
  const strip = r !== null && !isHalogen;
  const left = strip ? FACE : ZONE.left;
  const particles: Particle[] = [];
  let key = before ? Math.max(0, ...before.particles.map((p) => p.key)) : 0;
  const add = (id: PartId, charged: boolean, at: { x: number; y: number }, place = false): Particle => {
    const p: Particle = { key: ++key, id, charged, x: at.x, y: at.y, vx: 0, vy: 0, place: place ? { ...at } : null, tied: null };
    particles.push(p);
    return p;
  };
  if (strip) for (let c = 0; c < COLUMNS; c += 1) for (let row = 0; row < ROWS; row += 1) add(r.element, false, { x: stripX(c), y: stripY(row) }, true);
  const molecules = isHalogen && r ? r.n[0] * setsOf(r) : 0;
  const spots = scatter(k * (s.cations + s.anions) + molecules, left, 11);
  for (let i = 0; i < k * s.cations; i += 1) add(s.cation, true, spots.pop()!);
  for (let i = 0; i < k * s.anions; i += 1) add(s.anion, true, spots.pop()!);
  for (let i = 0; i < molecules; i += 1) {
    const one = add(r!.element, false, spots.pop()!);
    add(r!.element, false, { x: one.x + PAIR * 2, y: one.y }).tied = one.key;
  }
  return { t: 0, particles, trades: r?.reacts ? tradesOf(r, particles) : [] };
}

/** Who hands electrons to whom, a few at a time. */
function tradesOf(r: Reaction, particles: readonly Particle[]): Trade[] {
  const sets = setsOf(r);
  const isHalogen = elementOf(r.element).kind === "halogen";
  if (isHalogen) {
    const pairs = particles.filter((p) => p.id === r.element);
    const ions = particles.filter((p) => p.id === r.other);
    return Array.from({ length: pairs.length / 2 }, (_, i) => ({ at: START + i * EACH, takers: [pairs[i * 2].key, pairs[i * 2 + 1].key], givers: [ions[i * 2].key, ions[i * 2 + 1].key], gives: 1, done: false }));
  }
  // The strip's outside column, from the middle out.
  const face = particles.filter((p) => p.id === r.element).slice(-ROWS);
  const order = [2, 3, 1, 4, 0, 5].map((i) => face[i]);
  const givers = order.slice(0, r.n[0] * sets);
  const takers = particles.filter((p) => p.id === r.other && p.charged);
  // The smallest group whose electrons come out even.
  const [g, t] = [Math.abs(chargeOf(r.element)), Math.abs(chargeOf(r.other))];
  const lcm = [1, 2, 3, 4, 6].find((n) => n % g === 0 && n % t === 0)!;
  const [gs, ts] = [lcm / g, lcm / t];
  return Array.from({ length: givers.length / gs }, (_, i) => ({ at: START + i * EACH, givers: givers.slice(i * gs, (i + 1) * gs).map((p) => p.key), takers: takers.slice(i * ts, (i + 1) * ts).map((p) => p.key), gives: g, done: false }));
}

const SPEED = 0.034;
/** Moves everything on by `dt` seconds. */
export function step(v: View, dt: number, random: () => number = Math.random): void {
  v.t += dt;
  const by = new Map(v.particles.map((p) => [p.key, p]));
  const strip = v.particles.some((p) => p.place && !p.charged && p.x < FACE);
  for (const trade of v.trades) {
    if (trade.done || v.t < trade.at) continue;
    const givers = trade.givers.map((k) => by.get(k)!);
    const takers = trade.takers.map((k) => by.get(k)!);
    const isHalogen = elementOf(takers[0].id as never).kind === "halogen";
    if (isHalogen) {
      // The two ions come up beside the pair.
      const mid = { x: Math.min(ZONE.right - 0.06, Math.max(ZONE.left + 0.06, takers[0].x)), y: Math.min(ZONE.top - 0.08, takers[0].y) };
      if (!takers[0].place) takers[0].place = mid;
      givers.forEach((p, i) => (p.place ??= { x: mid.x + PAIR * 2 * i, y: mid.y + RADIUS * 2.3 }));
    } else
      takers.forEach((p, i) => {
        const g = givers[Math.min(i, givers.length - 1)];
        const beside = i >= givers.length ? i - givers.length + 1 : 0;
        p.place ??= { x: FACE + RADIUS * 1.05, y: Math.max(ZONE.bottom + RADIUS, Math.min(ZONE.top - RADIUS, g.y + (beside ? (g.y < 0 ? 1 : -1) * beside * RADIUS * 2.1 : 0))) };
      });
    if (v.t < trade.at + ARRIVE + CROSS) continue;
    trade.done = true;
    for (const p of [...givers, ...takers]) p.charged = !p.charged;
    if (isHalogen) {
      for (const p of [...givers, ...takers]) [p.place, p.tied] = [null, null];
      givers[1].tied = givers[0].key;
      takers[0].vy = -0.05;
      takers[1].vx = 0.06;
    } else if (takers[0].id === "H") {
      for (const p of takers) p.place = null;
      for (let i = 0; i + 1 < takers.length; i += 2) takers[i + 1].tied = takers[i].key;
      release(givers);
    } else {
      // An atom that lost its electrons leaves, and what took them moves into the gap.
      const gaps = givers.map((p) => ({ ...p.place! }));
      takers.forEach((p, i) => (p.place = gaps[i] ?? p.place));
      release(givers);
    }
  }
  const pairs = new Set(v.particles.map((p) => p.tied));
  for (const p of v.particles) {
    if (p.tied !== null) {
      const o = by.get(p.tied)!;
      const k = 1 - Math.exp(-dt * 9);
      p.x += (o.x + PAIR * 2 - p.x) * k;
      p.y += (o.y - p.y) * k;
      continue;
    }
    if (p.place) {
      const k = 1 - Math.exp(-dt * 4.5);
      p.x += (p.place.x - p.x) * k;
      p.y += (p.place.y - p.y) * k;
      continue;
    }
    const gas = p.id === "H" && !p.charged;
    p.vx += (random() - 0.5) * 0.25 * dt;
    p.vy += ((random() - 0.5) * 0.25 + (gas ? 0.12 : 0)) * dt;
    const left = (strip ? FACE + 0.004 : ZONE.left) + RADIUS;
    // Just freed from the strip: it goes straight out, past whatever took its place.
    const leaving = p.x < left;
    if (leaving) p.vx = Math.max(p.vx, 0.05);
    for (const o of v.particles) {
      if (o === p || o.tied === p.key || leaving) continue;
      // The other half of a pair counts too.
      const half = pairs.has(p.key) && Math.abs(p.x + PAIR * 2 - o.x) < Math.abs(p.x - o.x) ? PAIR * 2 : 0;
      const [dx, dy] = [p.x + half - o.x, p.y - o.y];
      const d = Math.hypot(dx, dy) || 0.001;
      const near = RADIUS * 2.3;
      if (d < near) {
        p.vx += (dx / d) * (near - d) * 14 * dt;
        p.vy += (dy / d || 1) * (near - d) * 14 * dt;
      }
    }
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const want = speed + (SPEED - speed) * Math.min(1, dt * (speed > SPEED ? 2 : 1));
    p.vx *= want / speed;
    p.vy *= want / speed;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const right = ZONE.right - RADIUS - (pairs.has(p.key) ? PAIR * 2 : 0);
    if (p.x < left && !leaving) [p.x, p.vx] = [left, Math.abs(p.vx)];
    if (p.x > right) [p.x, p.vx] = [right, -Math.abs(p.vx)];
    if (p.y < ZONE.bottom + RADIUS) [p.y, p.vy] = [ZONE.bottom + RADIUS, Math.abs(p.vy)];
    if (p.y > ZONE.top - RADIUS) [p.y, p.vy] = [ZONE.top - RADIUS, gas ? 0 : -Math.abs(p.vy)];
  }
}
function release(givers: Particle[]) {
  for (const p of givers) {
    p.place = null;
    p.vx = 0.08;
  }
}
/** How far across the electrons of a trade are, from 0 to 1 (null: not crossing). */
export function crossing(v: View, t: Trade): number | null {
  const along = (v.t - t.at - ARRIVE) / CROSS;
  return along > 0 && along < 1 ? along : null;
}
/** Where everything ends up, without the moving (reduced motion). */
export function settled(v: View): View {
  const random = seededRandom(5);
  const end = v.trades.length ? v.trades[v.trades.length - 1].at + ARRIVE + CROSS + 4 : 8;
  while (v.t < end) step(v, 1 / 30, random);
  return v;
}
