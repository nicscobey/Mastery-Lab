import * as THREE from "three";
import { DROPPER, squeezeOf } from "../../shell/hands/hand-pose";
import { dropperDistance } from "../../shell/hands/fit";
import type { FittedGrip } from "../../shell/hands/grips";
import type { Equipment } from "../types";

// The indicator dropper (model.tsx): drawn seated in its bottle on the rack
// and in the hand, the same model. Origin at its tip, y up its length.

/**
 * `dropper.pinch`: the bulb between the pads of the thumb and index finger,
 * from opposite sides (hand-pose.ts, DROPPER). Held at curl 0.8, the pads on
 * the rubber; a squeeze (curl 1) presses them in and the bulb squashes to
 * match (squeezeOf). The hand comes in from the student's right, its back
 * up and the other fingers tucked away behind the bulb, so the glass and its
 * drops stay in sight below it. Measured in lib/labs/titration/test/dropper-grip.test.ts
 * and hand-fit.test.ts.
 */
export const DROPPER_PINCH: FittedGrip = {
  tool: "dropper",
  family: "pinch",
  side: "right",
  pose: DROPPER,
  holdCurl: 0.8,
  squeeze: squeezeOf,
  place: {
    kind: "held",
    hand: { fingers: new THREE.Vector3(-0.6841, -0.2420, -0.6881), back: new THREE.Vector3(-0.1694, 0.9703, -0.1728) },
    offset: new THREE.Vector3(-0.1433, -0.1331, -0.031),
  },
};

/** `squeeze-dropper`'s parameters for the dropper: how it's taken from its bottle and held over a container's mouth. */
export const SQUEEZE_DROPPER = {
  /** As it sits in its bottle: its tip 2 mm above the bottle's base (the bottle draws it there). */
  seat: new THREE.Vector3(0, 0.002, 0),
  /** Lifted this far, its tip is clear of the bottle's neck (58 mm tall) by 4 cm. */
  lift: 0.1,
  /** Over a container: the tip 8 mm above the mouth and 8 mm toward the front right, the dropper leaning 18° that way. */
  above: 0.008,
  toward: new THREE.Vector3(0.3, 0, 0.95).normalize(),
  across: 0.008,
  leanDeg: 18,
};

/** Where the dropper's tip goes over a container's mouth (world), and how it leans: from the container's declared `mouth` port. */
export function overMouth(mouth: THREE.Vector3) {
  const s = SQUEEZE_DROPPER;
  const at = mouth.clone().add(new THREE.Vector3(0, s.above, 0)).addScaledVector(s.toward, s.across);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(s.toward.z, 0, -s.toward.x), (s.leanDeg * Math.PI) / 180);
  return { at, lean: { q, axis: new THREE.Vector3(0, 1, 0).applyQuaternion(q) } };
}

export const DROPPER_EQUIPMENT: Equipment = {
  id: "dropper",
  name: "Indicator dropper",
  grips: [DROPPER_PINCH],
  ports: { tip: new THREE.Vector3(0, 0, 0) },
  controls: [],
  verbs: ["pick-up", "put-down", "squeeze-dropper"],
  solid: (p) => {
    const d = dropperDistance(p);
    return Math.min(d.tube, d.collar, d.bulb);
  },
  keyboard: "Add 2 drops of indicator",
};
