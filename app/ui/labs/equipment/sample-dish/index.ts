import * as THREE from "three";
import { latheDistance } from "../../shell/hands/fit";
import type { Equipment } from "../types";

// A shallow dish holding metal samples, and the samples themselves
// (model.tsx). Origin at the center of the dish's base.

export const SAMPLE_DISH = { r: 0.075, h: 0.014 };
/** Samples are rods 18 mm across, as long as their volume needs (15–25 cm³: about 6–10 cm). */
export const ROD_R = 0.009;
export const rodLength = (volumeML: number) => (volumeML * 1e-6) / (Math.PI * ROD_R ** 2);

const OUTLINE: [number, number][] = [[0, 0], [SAMPLE_DISH.r, SAMPLE_DISH.h], [0, SAMPLE_DISH.h]];

export const SAMPLE_DISH_EQUIPMENT: Equipment = {
  id: "sample-dish",
  name: "Sample dish",
  grips: [],
  ports: { center: new THREE.Vector3(0, SAMPLE_DISH.h * 0.3, 0) },
  controls: [],
  verbs: ["pick-up", "put-down"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Sample dish: pick up a sample",
};
