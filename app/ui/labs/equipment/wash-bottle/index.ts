import * as THREE from "three";
import { BOTTLE } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// A wash bottle of distilled water (model.tsx): squeezed to add water a
// little at a time. Origin at the center of its base; the nozzle points +z.

export const WASH_BOTTLE = { r: 0.032, h: 0.13, capH: 0.02 };
const { r, h, capH } = WASH_BOTTLE;
const OUTLINE: [number, number][] = [[0, 0], [r, 0], [r, h * 0.8], [r * 0.6, h], [r * 0.4, h + capH], [0, h + capH]];


/**
 * `wash-bottle.power`: held upright round its body to squeeze it, palm facing left (hand-pose.ts, BOTTLE). Fitted: hand-fit.test.ts measures it against the
 * wash bottle.
 */
export const WASH_BOTTLE_POWER: FittedGrip = {
  tool: "wash-bottle",
  family: "power",
  side: "right",
  pose: BOTTLE,
  holdCurl: 0.7,
  turn: ALL_ROUND,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) },
    offset: new THREE.Vector3(-0.0596, -0.077, 0.0579),
  },
};

export const WASH_BOTTLE_EQUIPMENT: Equipment = {
  id: "wash-bottle",
  name: "Wash bottle",
  grips: [WASH_BOTTLE_POWER],
  ports: { nozzle: new THREE.Vector3(0, h + capH + 0.03, 0.05) },
  controls: [],
  verbs: ["pour"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Wash bottle: add a little water to bring the level to a line",
};
