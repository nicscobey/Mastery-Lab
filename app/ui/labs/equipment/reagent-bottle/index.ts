import * as THREE from "three";
import { BOTTLE } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// A glass reagent bottle (model.tsx): the 0.100 M NaOH and the unknown HCl.
// Origin at the center of its base.

export const REAGENT_BOTTLE = { h: 0.17, r: 0.042 };
const { h, r } = REAGENT_BOTTLE;
/** Its outside, closed (the model's lathe profile, model.tsx bottleProfile). */
const OUTLINE: [number, number][] = [[0, 0], [r - 0.003, 0], [r, 0.004], [r, h * 0.74], [r * 0.82, h * 0.84], [r * 0.42, h * 0.92], [r * 0.42, h], [0, h]];

/**
 * `reagent-bottle.power`: held upright in a palm that faces left, fingers
 * forward, wrapped round the lower half of the body (hand-pose.ts, BOTTLE), so the
 * neck and mouth show above it as it pours. Fitted:
 * hand-fit.test.ts measures it against the bottle.
 */
export const REAGENT_BOTTLE_POWER: FittedGrip = {
  tool: "reagent-bottle",
  family: "power",
  side: "right",
  pose: BOTTLE,
  holdCurl: 0.7,
  turn: ALL_ROUND,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) },
    offset: new THREE.Vector3(-0.07186, -0.0769, 0.0529),
  },
};

export const REAGENT_BOTTLE_EQUIPMENT: Equipment = {
  id: "reagent-bottle",
  name: "Reagent bottle",
  grips: [REAGENT_BOTTLE_POWER],
  ports: { mouth: new THREE.Vector3(0, h, 0) },
  controls: [],
  verbs: ["pick-up", "put-down", "pour"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Fill the burette with 0.100 M NaOH",
};
