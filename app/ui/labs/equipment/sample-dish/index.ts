import * as THREE from "three";
import { latheDistance } from "../../shell/hands/fit";
import type { Equipment } from "../types";

// A shallow dish holding the metal samples (../metal-sample). Origin at the center of the dish's base.

export const SAMPLE_DISH = { r: 0.075, h: 0.014 };
/** The samples are their own equipment (../metal-sample). */
export { ROD_R, rodLength } from "../metal-sample/index";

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
