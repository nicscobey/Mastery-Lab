import * as THREE from "three";
import type { SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { BALANCE } from "../equipment/balance/index";

// Where everything stands on the mole conversions bench (bench top y = 0). Meters. No React.

export const BALANCE_AT = new THREE.Vector3(0.05, 0, 0.06);
/** The top of the balance's pan, where the boat sits. */
export const PAN = BALANCE_AT.clone().add(new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z));
/** The weigh boat: deeper than the density lab's, to hold a mole of salt. */
export const BOAT = { top: 0.09, bottom: 0.074, h: 0.028 };
/** Its floor's area, about halfway up its walls, m². */
export const BOAT_AREA = ((BOAT.top + BOAT.bottom) / 2 - 0.002) ** 2;

export const JAR = { r: 0.036, h: 0.082 };
/** The three jars, in a row left of the balance. */
export const JAR_SPOTS = [new THREE.Vector3(-0.31, 0, 0.1), new THREE.Vector3(-0.205, 0, 0.1), new THREE.Vector3(-0.1, 0, 0.1)] as const;
export const jarId = (of: SubstanceId) => `jar-${of}`;

export const GOGGLES_AT = new THREE.Vector3(0.27, 0, 0.14);

/** The particle counter: a board on a stand, behind the balance. */
export const COUNTER = { w: 0.56, h: 0.28, x: -0.03, y: 0.288, z: -0.15 };
export const COUNTER_AT = new THREE.Vector3(COUNTER.x, COUNTER.y, COUNTER.z);

/** How a sample lies in the boat: spread level this deep, with a heap on top. Meters, from its volume in mL. */
export function heapOf(mL: number) {
  const v = mL * 1e-6;
  const slope = 0.42;
  const r = Math.min(BOAT.bottom / 2 - 0.003, Math.cbrt((3 * v) / (Math.PI * slope)));
  const inHeap = (Math.PI / 3) * r * r * r * slope;
  return { r, h: r * slope, level: Math.max(0, v - inHeap) / BOAT_AREA };
}
