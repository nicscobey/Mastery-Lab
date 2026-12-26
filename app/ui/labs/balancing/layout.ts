import * as THREE from "three";
import type { PieceId } from "@/lib/labs/balancing/chem";
import { FRONT_Z } from "../guided/layout";

// Where things stand on the balancing lab's bench, and the atoms' colors.

/** The model stands are either side of the scale: the left side of the equation on its left. */
export function standX(i: number, split: number): number {
  return i < split ? -0.112 - (split - 1 - i) * 0.078 : 0.112 + (i - split) * 0.078;
}
export const SCALE_AT = new THREE.Vector3(0, 0, FRONT_Z);
export const SWITCH_AT = new THREE.Vector3(0, 0, FRONT_Z + 0.012);
export const at = (x: number) => new THREE.Vector3(x, 0, FRONT_Z);

/** The usual model colors, a little deeper where a letter has to show. */
const COLORS: Record<PieceId, string> = { H: "#f3f5f7", C: "#4a5560", N: "#3f6fe0", O: "#e0453a", F: "#a6d86a", Na: "#a77be8", Mg: "#4fae8c", Al: "#b9c2cc", P: "#f09035", S: "#f2d13d", Cl: "#4fc15a", K: "#c06ad0", Ca: "#7ec8a0", Mn: "#b48ac8", Fe: "#d57a3a", Zn: "#8f9fc4", Ag: "#d4d9de", I: "#9a55c0", Ba: "#58b8a8", Pb: "#7d8794", NO3: "#5b8def", SO4: "#e8c43a", PO4: "#f0a050" };
export const colorOf = (p: PieceId) => COLORS[p];
const DARK: readonly PieceId[] = ["C", "N", "O", "I", "Pb", "K", "NO3"];
export const inkOf = (p: PieceId) => (DARK.includes(p) ? "#ffffff" : "#16202b");
