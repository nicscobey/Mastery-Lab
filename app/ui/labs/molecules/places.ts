import * as THREE from "three";
import type { El } from "@/lib/labs/molecules/chem";

// Where everything stands on the molecule bench (bench top y = 0), and the
// models' own sizes. Meters. No React.

/** The viewer: a console with three displays, and a wide window over it that the models float in. */
export const VIEWER = {
  x: 0,
  z: -0.1,
  base: { w: 0.56, h: 0.05, d: 0.17 },
  /** The displays' sloped panel. */
  panel: { w: 0.52, h: 0.085, tilt: -0.72 },
  window: { w: 0.54, h: 0.31, middleY: 0.243 },
};
/** The middle of the window, in the room. */
export const MODEL_AT = new THREE.Vector3(VIEWER.x, VIEWER.window.middleY, VIEWER.z + 0.075);
/** The two charged plates, either side of the model. */
export const PLATE_X = 0.247;

/** On the bench in front: dishes of parts, or the switch. */
export const FRONT_Z = 0.16;
export const DISH_R = 0.045;
export const dishX = (i: number, count: number) => (i - (count - 1) / 2) * 0.125;
export const SWITCH_AT = new THREE.Vector3(0.17, 0, FRONT_Z);

/** A bond's length, center to center, and the balls' sizes. Not to scale: real atoms overlap where they bond. */
export const BOND_L = 0.088;
export const CENTER_R = 0.03;
const SMALL: Partial<Record<El, number>> = { H: 0.018, F: 0.022, O: 0.023, N: 0.024, C: 0.026 };
export const outerR = (el: El | null) => (el ? (SMALL[el] ?? 0.027) : 0.022);
export const centerR = (el: El | null) => (el === "H" ? 0.022 : CENTER_R);

/** Usual model-kit colors, except where two would look alike. Every ball has its symbol on it too. */
export const COLORS: Record<El, string> = {
  H: "#f4f6f8",
  B: "#e8a08a",
  C: "#2b3036",
  N: "#2f5fe0",
  O: "#d6332c",
  F: "#8fd14f",
  Mg: "#3f8f5a",
  Si: "#c9a46b",
  P: "#e87a1f",
  S: "#f0c419",
  Cl: "#2fa34a",
  K: "#8a4fd0",
  Br: "#8e3b22",
};
/** Symbols that need dark letters. */
export const PALE: readonly El[] = ["H", "B", "F", "S", "Si"];

/** Two molecules side by side: how far each is from the middle, by how they face. */
export const PAIR_SCALE = 0.68;
export const PAIR_X = { opposite: 0.098, none: 0.104, sideways: 0.115, alike: 0.128, apart: 0.158 };
