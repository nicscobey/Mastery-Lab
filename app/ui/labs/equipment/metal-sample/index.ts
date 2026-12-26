import * as THREE from "three";
import { PIPETTE_HOLD } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// A metal sample (model.tsx): a plated rod 18 mm across, as long as its
// volume needs (15–25 cm³: about 6–10 cm). It stands on its end wherever it
// is (the dish, the weigh boat, the towel, the cylinder). Origin at the
// center of its base; the grip is measured on the shortest rod.

export const ROD_R = 0.009;
export const rodLength = (volumeML: number) => (volumeML * 1e-6) / (Math.PI * ROD_R ** 2);
/** The shortest rod (15 cm³), the hardest to hold clear of the bench. */
const SHORTEST = rodLength(15);

/**
 * `metal-sample.power`: held near its top, upright, palm facing left, as
 * the pipette is held (hand-pose.ts, PIPETTE_HOLD). The hand takes every
 * rod at the same height above its base, the top of the shortest rod, so
 * it always clears the bench. Fitted on the shortest rod: hand-fit.test.ts.
 */
export const METAL_SAMPLE_POWER: FittedGrip = {
  tool: "metal-sample",
  family: "power",
  side: "right",
  pose: PIPETTE_HOLD,
  holdCurl: 0.8,
  turn: ALL_ROUND,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) },
    offset: new THREE.Vector3(-0.03639, -0.065, -0.014 + SHORTEST),
  },
};

export const METAL_SAMPLE_EQUIPMENT: Equipment = {
  id: "metal-sample",
  name: "Metal sample",
  grips: [METAL_SAMPLE_POWER],
  ports: { top: new THREE.Vector3(0, SHORTEST, 0) },
  controls: [],
  verbs: ["pick-up", "put-down", "slide-in-solid"],
  solid: (p) => latheDistance(p, [[0, 0], [ROD_R, 0], [ROD_R, SHORTEST], [0, SHORTEST]]),
  keyboard: "Metal sample: put it on the balance or slide it into the cylinder",
};
