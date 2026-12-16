import * as THREE from "three";
import { latheDistance } from "../../shell/hands/fit";
import type { Equipment } from "../types";

// A 100 mL graduated cylinder (model.tsx): 1 mL markings, numbered every
// 10 mL. Origin at the center of its foot. Water levels are exact: the
// inside is a true cylinder from the 0 mark up.

export const CYLINDER_100 = {
  capacityML: 100,
  rInner: 0.0133,
  rOuter: 0.0148,
  /** Height of the inside floor (the 0 mL level) above the foot's base. */
  floorY: 0.012,
  foot: { r: 0.036, h: 0.008 },
  /** The top of the glass (the spout's lip). */
  topY: 0.235,
};
const { rInner, rOuter, floorY, foot, topY } = CYLINDER_100;

/** Height of a liquid surface holding `mL` (samples included), from the foot's base. */
export const cylinderLevelY = (mL: number) => floorY + (Math.max(0, mL) * 1e-6) / (Math.PI * rInner ** 2);
/** The meniscus at `mL`, for the eye-level view. */
export const CYLINDER_MARK_Y = (mL: number) => cylinderLevelY(mL);

const OUTLINE: [number, number][] = [[0, 0], [foot.r, 0], [foot.r, foot.h], [rOuter, foot.h], [rOuter, topY], [0, topY]];

export const GRADUATED_CYLINDER_EQUIPMENT: Equipment = {
  id: "graduated-cylinder",
  name: "Graduated cylinder (100 mL)",
  // Tilted and emptied with a tool motion for now; held grips come with the hands.
  grips: [],
  ports: { mouth: new THREE.Vector3(0, topY, 0) },
  controls: [],
  verbs: ["read", "pour", "slide-in-solid"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Graduated cylinder: read the level, slide a sample in, pour it out",
};
