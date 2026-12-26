import * as THREE from "three";
import { colorOf, elementOf, halogenColor, react, solutionOf, type ElementId, type PartId } from "@/lib/labs/metals/chem";
import type { Stage } from "@/lib/labs/metals/stage";
import { PROJECTOR } from "../shell/hologram/layout";

// Where things are on the activity series lab's hologram table, and their colors.

/** The magnified surface: its middle, in the light, and how much larger than its own units (lib/labs/metals/surface.ts) it's drawn. */
export const SURFACE_AT = new THREE.Vector3(0, 0.262, PROJECTOR.z);
export const SCALE = 1.3;
/** Let go of a strip this near the middle and it goes in. */
export const CATCH_R = 0.27;
export const READOUTS_AT: [number, number, number] = [0, 0.555, PROJECTOR.z - 0.03];
export const BEAKER = { r: 0.031, h: 0.074 };

/** The metal itself: strips, coats and atoms. */
const METAL: Partial<Record<ElementId, string>> = { Mg: "#c6cbc4", Al: "#d3d8dd", Zn: "#aeb9c6", Fe: "#a49c96", Ni: "#c9c3ae", Sn: "#cfd2d4", Pb: "#8b919b", Cu: "#c8703f", Ag: "#e3e6ea", Au: "#e6b93a" };
export const metalColor = (id: ElementId) => METAL[id] ?? "#c3c9cf";
/** Atoms are pale, with a dark symbol; ions are deep colors with a white one. */
const ATOM: Partial<Record<ElementId, string>> = { H: "#f4f6f8", F: "#cfe6a8", Cl: "#8fd49b", Br: "#d98d6d", I: "#b79ad6" };
export const atomColor = (id: ElementId) => ATOM[id] ?? metalColor(id);
const ION: Partial<Record<PartId, string>> = { Mg: "#14808a", Al: "#5a6fa8", Zn: "#4d5f8c", Fe: "#a8481a", Ni: "#1f7d4a", Sn: "#7a5c8e", Pb: "#3d4652", H: "#c2342c", Cu: "#1f78c8", Ag: "#5f6b78", F: "#6d8f1f", Cl: "#25873d", Br: "#8e3b22", I: "#6b3fa0", Na: "#7d4fd0", K: "#a83f94", SO4: "#8a6900", NO3: "#2f5fe0" };
export const ionColor = (id: PartId) => ION[id] ?? "#566779";

export const WATER = "#dcebf4";
export type BeakerLook = { liquid: string; strip: string | null; coat: string | null; bubbles: boolean };
/** What the beaker looks like once `along` (0 to 1) of the reaction is over. */
export function beakerLook(stage: Stage, along: number): BeakerLook {
  const plain = colorOf(solutionOf(stage.solution).cation) ?? WATER;
  if (!stage.element) return { liquid: plain, strip: null, coat: null, bubbles: false };
  const r = react(stage.element, stage.solution);
  const fade = (from: string, to: string) => `#${new THREE.Color(from).lerp(new THREE.Color(to), along).getHexString()}`;
  if (elementOf(r.element).kind === "halogen") return { liquid: fade(halogenColor(r.element), halogenColor(r.reacts ? r.other : r.element)), strip: null, coat: null, bubbles: false };
  const coated = r.reacts && r.other !== "H" && along > 0;
  return { liquid: r.reacts ? fade(plain, colorOf(r.element) ?? WATER) : plain, strip: metalColor(r.element), coat: coated ? (r.other === "Cu" ? "#a4502a" : r.other === "Ag" ? "#7e858d" : "#6d747c") : null, bubbles: r.reacts && r.other === "H" };
}
