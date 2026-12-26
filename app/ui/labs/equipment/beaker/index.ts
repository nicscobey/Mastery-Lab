import * as THREE from "three";
import { BOTTLE } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// A 250 mL beaker of water (model.tsx), to refill the graduated cylinder.
// Origin at the center of its base.

export const BEAKER_250 = { rOuter: 0.0355, rInner: 0.0335, h: 0.095, floor: 0.003 };
const { rOuter, h } = BEAKER_250;
const OUTLINE: [number, number][] = [[0, 0], [rOuter, 0], [rOuter, h], [0, h]];

/** Height of `mL` of water in it. */
export const beakerLevelY = (mL: number) => BEAKER_250.floor + (Math.max(0, mL) * 1e-6) / (Math.PI * BEAKER_250.rInner ** 2);


/**
 * `beaker.power`: held upright round its body, palm facing left, as the reagent bottles are (hand-pose.ts, BOTTLE). Fitted: hand-fit.test.ts measures it against the
 * beaker.
 */
export const BEAKER_POWER: FittedGrip = {
  tool: "beaker",
  family: "power",
  side: "right",
  pose: BOTTLE,
  holdCurl: 0.7,
  turn: ALL_ROUND,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) },
    offset: new THREE.Vector3(-0.06346, -0.077, 0.0499),
  },
};

export const BEAKER_EQUIPMENT: Equipment = {
  id: "beaker",
  name: "Beaker (250 mL)",
  grips: [BEAKER_POWER],
  ports: { spout: new THREE.Vector3(0, h, rOuter) },
  controls: [],
  verbs: ["pour"],
  solid: (p) => latheDistance(p, OUTLINE),
  keyboard: "Beaker of water: pour into the cylinder",
};
