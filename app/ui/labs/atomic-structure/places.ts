import * as THREE from "three";
import type { Particle } from "@/lib/labs/atomic-structure/atoms";
import { PROJECTOR } from "../shell/hologram/table";

// Where everything is on the hologram table (its top is y = 0), and the
// model atom's own sizes. Meters. No React.

/** The middle of the atom, in the light over the projector. */
export const ATOM_AT = new THREE.Vector3(0, 0.29, PROJECTOR.z);
/** The displays, over the atom. */
export const READOUTS_AT: [number, number, number] = [0, 0.555, PROJECTOR.z - 0.03];

/** The three pads that make particles, along the student's edge. */
export const PAD_R = 0.056;
export const PADS: Record<Particle, THREE.Vector3> = {
  p: new THREE.Vector3(-0.19, 0, 0.32),
  n: new THREE.Vector3(0, 0, 0.335),
  e: new THREE.Vector3(0.19, 0, 0.32),
};
export const PAD_IDS: Record<Particle, string> = { p: "protons", n: "neutrons", e: "electrons" };
/** Where a pad's particles float. */
export const padTop = (what: Particle) => PADS[what].clone().setY(0.05);

export const NUCLEON_R = 0.0138;
export const ELECTRON_R = 0.0122;
/** Each shell's radius, from the nucleus out. Not to scale: a real one would be thousands of times the nucleus's size. */
export const SHELL_R = [0.08, 0.12, 0.16, 0.2] as const;
/** Let go of a particle this near the atom's middle and it goes in. */
export const CATCH_R = 0.24;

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
