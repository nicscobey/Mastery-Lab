import { seededRandom } from "../core/sim/random";
import { TANK, keepInside, scatter, type Spot } from "../guided/tank";
import { dissolvedProduct, ionOf, ionsOf, mix, solutionOf, type IonCount, type IonId, type SolutionId } from "./chem";
import type { Stage } from "./stage";

// The magnified drop, in the hologram table's light: how many of each ion to
// draw, and how they move. Ions that stay dissolved drift about; the two that
// make a solid lock into a lattice on the floor of the tank
// (lib/labs/guided/tank.ts). Not to scale, and the water isn't drawn (Salty
// says so).

export type DrawnIon = {
  key: number;
  id: IonId;
  /** Which bottle it came from. */
  from: 0 | 1;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Its place in a crystal or a precipitate (null: dissolved). */
  place: Spot | null;
  /** Seconds before it goes to its place. */
  wait: number;
  /** Dissolved before and after: circled once the spectators are pointed out. */
  spectator: boolean;
};
const MOST = 13;
export const ionRadius = (id: IonId) => (ionOf(id).poly ? (id === "OH" ? 0.023 : 0.026) : id === "Mg" || id === "Al" || id === "Fe" ? 0.021 : 0.023);

const total = (ions: readonly IonCount[]) => ions.reduce((n, i) => n + i.n, 0);
const setsOf = (each: number) => Math.max(1, Math.min(4, Math.floor(MOST / each)));
/** The ions of what's in the light, in whole formula units and in the balanced equation's amounts. */
export function amounts(stage: Stage, partner: SolutionId | null = null): { a: IonCount[]; b: IonCount[] } {
  const many = (ions: IonCount[], k: number) => ions.map((i) => ({ ...i, n: i.n * k }));
  if (stage.kind === "crystal") {
    const one = ionsOf(solutionOf(stage.id));
    return { a: many(one, setsOf(total(one))), b: [] };
  }
  const [a, b = partner] = stage.drops;
  if (!a) return { a: [], b: [] };
  if (!b) {
    const one = ionsOf(solutionOf(a));
    return { a: many(one, Math.min(3, setsOf(total(one)))), b: [] };
  }
  const m = mix(a, b);
  const [x, y] = [ionsOf(m.a, m.n[0]), ionsOf(m.b, m.n[1])];
  const k = Math.min(3, setsOf(total(x) + total(y)));
  return { a: many(x, k), b: stage.drops.length === 2 ? many(y, k) : [] };
}

/** A block of ions with opposite charges side by side, as far as the numbers allow: `columns` across and `deep` toward the student, from the bottom up. */
export function lattice(cation: IonCount, anion: IonCount, columns: number, deep: number, floor: number): (Spot & { id: IonId })[] {
  const gap = 2 * Math.max(ionRadius(cation.id), ionRadius(anion.id)) * 1.12;
  const left = { [cation.id]: cation.n, [anion.id]: anion.n } as Record<IonId, number>;
  const count = cation.n + anion.n;
  const grid: IonId[] = [];
  const layer = columns * deep;
  /** Which column, row toward the student, and layer up. */
  const cell = (i: number) => [i % columns, Math.floor((i % layer) / columns), Math.floor(i / layer)];
  for (let i = 0; i < count; i += 1) {
    const next = [i % columns ? grid[i - 1] : null, i % layer >= columns ? grid[i - columns] : null, grid[i - layer] ?? null];
    const against = (id: IonId) => next.filter((n) => n === id).length;
    const [c, a] = [cation.id, anion.id];
    const pick = !left[c] ? a : !left[a] ? c : against(c) !== against(a) ? (against(c) < against(a) ? c : a) : left[a] >= left[c] ? a : c;
    left[pick] -= 1;
    grid.push(pick);
  }
  // Trade places while that brings unlike charges closer and like ones apart.
  const charge = grid.map((id) => ionOf(id).charge);
  const near = (i: number, j: number) => 1 / cell(i).reduce((d, c, k) => d + (c - cell(j)[k]) ** 2, 0);
  const energy = () => charge.reduce((sum, q, i) => charge.slice(0, i).reduce((s, p, j) => s + q * p * near(i, j), sum), 0);
  for (let again = true, best = energy(); again; ) {
    again = false;
    for (let i = 0; i < count; i += 1)
      for (let j = 0; j < i; j += 1) {
        if (grid[i] === grid[j]) continue;
        const swap = () => {
          [grid[i], grid[j]] = [grid[j], grid[i]];
          [charge[i], charge[j]] = [charge[j], charge[i]];
        };
        swap();
        const now = energy();
        if (now < best - 1e-9) [best, again] = [now, true];
        else swap();
      }
  }
  return grid.map((id, i) => {
    const [column, row, up] = cell(i);
    const inLayer = Math.min(layer, count - up * layer);
    const inRow = Math.min(columns, inLayer - row * columns);
    const rows = Math.ceil(inLayer / columns);
    return { id, x: (column - (inRow - 1) / 2) * gap, y: floor + (up + 0.5) * gap, z: (row - (rows - 1) / 2) * gap };
  });
}

/** The ions to draw for `stage`. Any that were there already carry on from where they are. */
export function ionsFor(stage: Stage, partner: SolutionId | null, before: readonly DrawnIon[]): DrawnIon[] {
  const { a, b } = amounts(stage, partner);
  const start = scatter(total(a) + total(b), 7, 0.024);
  const ions: DrawnIon[] = [];
  const free = [...before];
  let key = before.reduce((k, i) => Math.max(k, i.key), 0);
  const add = (list: IonCount[], from: 0 | 1) => {
    for (const { id, n } of list)
      for (let i = 0; i < n; i += 1) {
        const was = free.findIndex((f) => f.id === id && f.from === from);
        const old = was >= 0 ? free.splice(was, 1)[0] : null;
        const at = start[ions.length];
        ions.push({ key: old?.key ?? ++key, id, from, x: old?.x ?? at.x, y: old?.y ?? (from === 1 && before.length ? TANK.top - 0.03 : at.y), z: old?.z ?? at.z, vx: old?.vx ?? 0, vy: old?.vy ?? (from === 1 ? -0.06 : 0), vz: old?.vz ?? 0, place: null, wait: 0, spectator: false });
      }
  };
  add(a, 0);
  add(b, 1);
  const lock = (places: (Spot & { id: IonId })[], wait: number, each: number) => {
    places.forEach((p, i) => {
      const ion = ions.find((o) => o.id === p.id && !o.place)!;
      ion.place = { x: p.x, y: p.y, z: p.z };
      ion.wait = wait + i * each;
    });
  };
  if (stage.kind === "crystal") {
    if (!stage.dissolved) {
      const block = lattice(a[0], a[1], a[0].n + a[1].n > 8 ? 3 : 2, 2, -0.06);
      lock(block, 0, 0);
      for (const ion of ions) Object.assign(ion, ion.place);
    }
    return ions;
  }
  if (stage.drops.length < 2) return ions;
  const m = mix(stage.drops[0], stage.drops[1]);
  if (!m.solid) return ions;
  const of = (id: IonId) => ({ id, n: ions.filter((i) => i.id === id).length });
  lock(lattice(of(m.solid.cation), of(m.solid.anion), 3, 2, TANK.bottom), 0.9, 0.28);
  const rest = dissolvedProduct(m);
  for (const ion of ions) ion.spectator = ion.id === rest.cation || ion.id === rest.anion;
  return ions;
}

const SPEED = 0.034;
/** Moves every ion on by `dt` seconds. */
export function drift(ions: readonly DrawnIon[], dt: number, random: () => number = Math.random): void {
  for (const i of ions) {
    if (i.place && i.wait <= 0) {
      const k = 1 - Math.exp(-dt * 3.2);
      i.x += (i.place.x - i.x) * k;
      i.y += (i.place.y - i.y) * k;
      i.z += (i.place.z - i.z) * k;
      continue;
    }
    i.wait -= dt;
    i.vx += (random() - 0.5) * 0.25 * dt;
    i.vy += (random() - 0.5) * 0.25 * dt;
    i.vz += (random() - 0.5) * 0.25 * dt;
    for (const o of ions) {
      if (o === i) continue;
      const dx = i.x - o.x;
      const dy = i.y - o.y;
      const dz = i.z - o.z;
      const d = Math.hypot(dx, dy, dz) || 0.001;
      const near = (ionRadius(i.id) + ionRadius(o.id)) * 1.12;
      // Straight up when they're on the same spot, so they still come apart.
      if (d < near) {
        i.vx += (dx / d) * (near - d) * 14 * dt;
        i.vy += (dy / d || 1) * (near - d) * 14 * dt;
        i.vz += (dz / d) * (near - d) * 14 * dt;
      }
    }
    const speed = Math.hypot(i.vx, i.vy, i.vz) || 1;
    const want = speed > SPEED ? speed + (SPEED - speed) * Math.min(1, dt * 2) : speed + (SPEED - speed) * Math.min(1, dt);
    i.vx *= want / speed;
    i.vy *= want / speed;
    i.vz *= want / speed;
    i.x += i.vx * dt;
    i.y += i.vy * dt;
    i.z += i.vz * dt;
    const r = ionRadius(i.id);
    keepInside(i, r);
    if (i.y < TANK.bottom + r) [i.y, i.vy] = [TANK.bottom + r, Math.abs(i.vy)];
    if (i.y > TANK.top - r) [i.y, i.vy] = [TANK.top - r, -Math.abs(i.vy)];
  }
}
/** Where everything ends up, without the moving (reduced motion). */
export function settled(ions: DrawnIon[]): DrawnIon[] {
  const random = seededRandom(3);
  for (let i = 0; i < 400; i += 1) drift(ions, 1 / 30, random);
  return ions;
}
