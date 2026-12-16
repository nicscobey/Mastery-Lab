import * as THREE from "three";
import { GOGGLES_HOLD } from "../../shell/hands/hand-pose";
import type { FittedGrip } from "../../titration/grips";
import type { Equipment } from "../types";

// Safety goggles (model.tsx). Their own space: lens front +z, bench y = 0;
// −x is the end on the wearer's right.

/**
 * `goggles.pinch`: held by the arm on the student's right, just behind the
 * hinge, as you'd pick up glasses: fingers pointing forward along the arm
 * (a little up), palm in toward the lens and turned down over the arm, so
 * the forearm runs down and back toward the body.
 */
function armGrip() {
  const fingers = new THREE.Vector3(0.15, 0.25, 0.95);
  const back = new THREE.Vector3(-0.7, 0.7, 0);
  // The pinch (on the arm, near the hinge), and the wrist about a palm's length back from it.
  const pinch = new THREE.Vector3(-0.075, 0.04, -0.03);
  const f = fingers.clone().normalize();
  const wrist = pinch.clone().addScaledVector(f, -0.09).addScaledVector(back.clone().normalize(), 0.02);
  const y = fingers.clone().normalize().negate();
  const x = back.clone().sub(y.clone().multiplyScalar(back.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const hand = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return { hand: { fingers, back }, offset: wrist.clone().negate().applyQuaternion(hand.clone().invert()) };
}

export const GOGGLES_PINCH: FittedGrip = { tool: "goggles", family: "pinch", side: "right", pose: GOGGLES_HOLD, holdCurl: 0.8, place: { kind: "held", ...armGrip() } };

export const GOGGLES_EQUIPMENT: Equipment = {
  id: "goggles",
  name: "Safety goggles",
  grips: [GOGGLES_PINCH],
  ports: {},
  controls: [],
  verbs: ["pick-up", "put-on-goggles"],
  // A thin frame, not a solid: the fit test measures how close the fingers come to it (model.tsx's geometry).
  solid: null,
  keyboard: "Safety goggles: put them on",
};
