import * as THREE from "three";
import type { Particle } from "@/lib/labs/atomic-structure/atoms";

// Where everything stands on the atomic structure bench (bench top y = 0),
// and the model atom's own sizes. Meters. No React.

/** The atom builder: a console with three displays, and a round window over it that the atom floats in. */
export const BUILDER = {
  x: 0,
  z: -0.1,
  base: { w: 0.46, h: 0.05, d: 0.17 },
  /** The displays' sloped panel. */
  panel: { w: 0.43, h: 0.085, tilt: -0.72 },
  /** The window's middle, over the bench, and its radius. */
  middleY: 0.302,
  windowR: 0.182,
};
/** The nucleus, in the room. */
export const ATOM_AT = new THREE.Vector3(BUILDER.x, BUILDER.middleY, BUILDER.z + 0.03);

/** The dishes of spare particles, in front of the builder. */
export const DISH_R = 0.052;
export const DISHES: Record<Particle, THREE.Vector3> = {
  p: new THREE.Vector3(-0.15, 0, 0.16),
  n: new THREE.Vector3(0, 0, 0.16),
  e: new THREE.Vector3(0.15, 0, 0.16),
};
export const DISH_IDS: Record<Particle, string> = { p: "protons", n: "neutrons", e: "electrons" };

export const NUCLEON_R = 0.0105;
export const ELECTRON_R = 0.0082;
/** Each shell's radius, from the nucleus out. Not to scale: a real one would be thousands of times the nucleus's size. */
export const SHELL_R = [0.062, 0.094, 0.126, 0.158] as const;

/**
 * Where nucleons sit: spheres packed as closely as they go, nearest the
 * middle first, so a nucleus is a ball whatever its size.
 */
export const NUCLEUS_SLOTS: readonly THREE.Vector3[] = (() => {
  const a = NUCLEON_R * Math.SQRT2;
  const points: THREE.Vector3[] = [];
  for (let x = -4; x <= 4; x += 1)
    for (let y = -4; y <= 4; y += 1)
      for (let z = -4; z <= 4; z += 1) if ((x + y + z) % 2 === 0) points.push(new THREE.Vector3(x * a, y * a, z * a));
  // Off the lattice's own symmetry, so ties break the same way every time and it looks like a cluster, not a crystal.
  const middle = new THREE.Vector3(0.31 * a, 0.17 * a, 0.23 * a);
  return points
    .map((p) => p.sub(middle))
    .sort((p, q) => p.lengthSq() - q.lengthSq())
    .slice(0, 44)
    .map((p) => p.applyEuler(new THREE.Euler(0.5, 0.35, 0.2)));
})();

/** Which slot each proton and neutron takes: the two kinds mixed evenly. The ball is centered on the nucleus's middle. */
export function nucleusOrder(p: number, n: number): { p: number[]; n: number[]; middle: THREE.Vector3 } {
  const out = { p: [] as number[], n: [] as number[] };
  const total = p + n;
  const middle = new THREE.Vector3();
  for (let i = 0; i < total; i += 1) {
    // Keep the share of protons so far as near p/total as it can be.
    const due = Math.round(((i + 1) * p) / total);
    (out.p.length < due && out.p.length < p ? out.p : out.n).push(i);
    middle.add(NUCLEUS_SLOTS[i]);
  }
  if (total) middle.divideScalar(total);
  return { ...out, middle };
}
