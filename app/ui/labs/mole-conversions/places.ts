import * as THREE from "three";
import type { SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { BALANCE } from "../equipment/balance/index";
import { padPlaces } from "../shell/hologram/pad";

// Where everything stands on the hologram table in mole conversions. Meters. No React.

/** Along the near edge: two jars, the balance, the third jar and the goggles. */
const [first, second, middle, third, last] = padPlaces(5);
/** The jars and the weigh boat, a little smaller than the bench's, to fit the table. */
export const JAR = { r: 0.036, h: 0.082 };
/** The three jars' pads. */
export const JAR_SPOTS = [first, second, third] as const;
export const GOGGLES_AT = last;
export const jarId = (of: SubstanceId) => `jar-${of}`;
/** How high over a pad's place a thing stands on it. */
export const ON_PAD = 0.008;
export const GOGGLES_ON_PAD = GOGGLES_AT.clone().setY(GOGGLES_AT.y + ON_PAD);

/** The balance, and how much of its real size it's drawn. */
export const BALANCE_SIZE = 0.74;
export const BALANCE_AT = middle.clone().add(new THREE.Vector3(0, 0, -0.012));
/** The top of the balance's pan, where the boat sits, in the room. */
export const PAN = BALANCE_AT.clone().add(new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z).multiplyScalar(BALANCE_SIZE));
/** Let go of a scoop this near the boat and it goes in. */
export const BOAT_REACH = 0.12;
/** The weigh boat: deeper than the density lab's, to hold a mole of salt. */
export const BOAT = { top: 0.09, bottom: 0.074, h: 0.028 };
/** Its floor's area, about halfway up its walls, m². */
export const BOAT_AREA = ((BOAT.top + BOAT.bottom) / 2 - 0.002) ** 2;

/** How a sample lies in the boat: spread level this deep, with a heap on top. Meters, from its volume in mL. */
export function heapOf(mL: number) {
  const v = mL * 1e-6;
  const slope = 0.42;
  const r = Math.min(BOAT.bottom / 2 - 0.003, Math.cbrt((3 * v) / (Math.PI * slope)));
  const inHeap = (Math.PI / 3) * r * r * r * slope;
  return { r, h: r * slope, level: Math.max(0, v - inHeap) / BOAT_AREA };
}
