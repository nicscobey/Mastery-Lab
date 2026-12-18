import * as THREE from "three";
import type { Equipment } from "../types";

// An electronic balance (model.tsx): 400 g, reads to 0.01 g, with a weigh
// boat. Origin at the center of its feet; the pan is round, on top, toward
// the back; the display and the Tare key are on a raised, sloped console at
// the front, turned up toward the student so the number can be read from
// the bench and from close up.

export const BALANCE = {
  w: 0.2,
  d: 0.25,
  h: 0.055,
  /** The pan: center, radius and top. */
  pan: { z: -0.03, r: 0.062, top: 0.066 },
  /** The weigh boat: square, inside the pan. */
  boat: { size: 0.075, h: 0.012 },
  /** The console: a wedge on the top's front edge. Its face rises `rise` from the front, tilted `tilt` from flat (toward the student). */
  panel: { front: 0.12, rise: 0.04, tilt: 0.96 },
  /** The display (on the console's face): across from `x`, this wide and tall. */
  display: { x: -0.028, w: 0.11, h: 0.032 },
  /** The Tare key, right of the display. */
  tare: { x: 0.062, w: 0.038, h: 0.026 },
};
const { w, d, h } = BALANCE;

/** How far the console's face runs back, and its length up the slope. */
export const PANEL_RUN = BALANCE.panel.rise / Math.tan(BALANCE.panel.tilt);
export const PANEL_SLOPE = Math.hypot(BALANCE.panel.rise, PANEL_RUN);
/** The middle of the console's face (the balance's own frame). */
export const PANEL_MID = new THREE.Vector3(0, h + BALANCE.panel.rise / 2, BALANCE.panel.front - PANEL_RUN / 2);

/** A point on the console's face, `x` across (the balance's own frame): where the display and the Tare key are. */
export const onPanel = (x: number) => PANEL_MID.clone().setX(x);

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
