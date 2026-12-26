import * as THREE from "three";
import type { IonId, SolutionId } from "@/lib/labs/ions/chem";
import { FRONT_Z } from "../guided/places";

// Where things stand on the ionic equations bench, and the ions' colors.

export const PLATE_AT = new THREE.Vector3(0, 0, FRONT_Z + 0.015);
export const PLATE = { w: 0.142, h: 0.012, d: 0.1, well: 0.0165 };
export const SWITCH_AT = new THREE.Vector3(0, 0, FRONT_Z);
/** The dropper bottles stand either side of the spot plate. */
export function bottleX(i: number, count: number): number {
  const left = Math.ceil(count / 2);
  const gap = 0.066;
  return i < left ? -0.118 - (left - 1 - i) * gap : 0.118 + (i - left) * gap;
}
export const bottleAt = (list: readonly SolutionId[], id: SolutionId) => new THREE.Vector3(bottleX(list.indexOf(id), list.length), 0, FRONT_Z);

/** Every ball has its symbol and charge on it too, so color is never the only clue. */
export const ION_COLORS: Record<IonId, string> = {
  Na: "#7d4fd0",
  K: "#a83f94",
  NH4: "#2f5fe0",
  Ag: "#77838f",
  Mg: "#14808a",
  Ca: "#c8641b",
  Ba: "#6f7f1f",
  Zn: "#566779",
  Pb: "#3d4652",
  Cu: "#1f78c8",
  Fe: "#a8481a",
  Al: "#6a7fa3",
  Cl: "#25873d",
  Br: "#8e3b22",
  OH: "#d6332c",
  NO3: "#2f5fe0",
  CO3: "#2b3036",
  SO4: "#d9a90f",
  PO4: "#e87a1f",
};
export const OXYGEN = "#d6332c";
export const HYDROGEN = "#f4f6f8";
