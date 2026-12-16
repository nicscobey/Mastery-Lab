import * as THREE from "three";
import { latheDistance } from "../../shell/hands/fit";
import type { Equipment } from "../types";

// A 250 mL beaker of water (model.tsx), to refill the graduated cylinder.
// Origin at the center of its base.

export const BEAKER_250 = { rOuter: 0.0355, rInner: 0.0335, h: 0.095, floor: 0.003 };
const { rOuter, h } = BEAKER_250;
const OUTLINE: [number, number][] = [[0, 0], [rOuter, 0], [rOuter, h], [0, h]];

/** Height of `mL` of water in it. */
export const beakerLevelY = (mL: number) => BEAKER_250.floor + (Math.max(0, mL) * 1e-6) / (Math.PI * BEAKER_250.rInner ** 2);

export const BEAKER_EQUIPMENT: Equipment = {
  id: "beaker",
  name: "Beaker (250 mL)",
  grips: [],
  ports: { spout: new THREE.Vector3(0, h, rOuter) },
  controls: [],
  verbs: ["pour"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Beaker of water: pour into the cylinder",
};
