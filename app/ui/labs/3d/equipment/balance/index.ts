import * as THREE from "three";
import type { Equipment } from "../types";

// An electronic balance (model.tsx): 400 g, reads to 0.01 g, with a weigh
// boat. Origin at the center of its feet; the pan is round, on top, toward
// the back; the display and the Tare key are on the sloped front.

export const BALANCE = {
  w: 0.2,
  d: 0.25,
  h: 0.055,
  /** The pan: center, radius and top. */
  pan: { z: -0.03, r: 0.062, top: 0.066 },
  /** The weigh boat: square, inside the pan. */
  boat: { size: 0.075, h: 0.012 },
};
const { w, d, h } = BALANCE;

/** A box's signed distance (half sizes `s`, centered at `c`). */
export function boxDistance(p: THREE.Vector3, c: THREE.Vector3, s: THREE.Vector3) {
  const q = new THREE.Vector3(Math.abs(p.x - c.x) - s.x, Math.abs(p.y - c.y) - s.y, Math.abs(p.z - c.z) - s.z);
  const outside = new THREE.Vector3(Math.max(q.x, 0), Math.max(q.y, 0), Math.max(q.z, 0)).length();
  return outside + Math.min(Math.max(q.x, q.y, q.z), 0);
}

export const BALANCE_EQUIPMENT: Equipment = {
  id: "balance",
  name: "Balance",
  // Pressed and loaded, not held: no grips.
  grips: [],
  /** Where the boat (or a sample) sits. */
  ports: { pan: new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z) },
  controls: [],
  verbs: ["tare", "wait-until-steady", "read"],
  solid: (p) => boxDistance(p, new THREE.Vector3(0, h / 2, 0), new THREE.Vector3(w / 2, h / 2, d / 2)),
  keyboard: "Balance: put the boat on or take it off, Tare, read the mass",
};
