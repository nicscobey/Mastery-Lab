import * as THREE from "three";
import { handInTool, type FittedGrip, type Side } from "./grips";

// The student's arms come from their own body, in every lab (Nic,
// 2026-12-25): the left arm always from the lower left corner of the screen,
// the right arm from the lower right, wherever the camera is and whatever
// the hand is doing. This file works out how; no React, so the unit tests
// can check it (lib/labs/titration/test/reach.test.ts).
//
// Two things bring the arm in from its corner:
// 1. The hand turns round what it holds. Most tools are round, so a fitted
//    grip still fits after turning about the tool's axis (`FittedGrip.turn`).
//    The hand takes the turn that brings its wrist nearest the corner.
// 2. The wrist bends the rest of the way: the forearm always runs from the
//    wrist toward the corner, whichever way the hand faces.

/** Where the middle of each arm leaves the screen, wherever its hand is (−1…1 across, at the bottom edge): just inside the lower corner, as its upper side spreads wider, coming nearer. */
const LEAVES = 0.88;
/** It goes on this far past there (−1…1 units), so its end never shows. */
const PAST = 0.55;
/** A hand nearer the edges than this (−1…1) still gets an arm that runs down and out to its own side. */
const INSIDE = 0.8;
/** And how far away that is, as a share of the hand's distance: the arm comes toward the student without being seen end on. */
const NEARNESS = 0.6;

const sideSign = (side: Side) => (side === "left" ? -1 : 1);

/** The point in the room, just off the lower corner of the screen, that the arm runs to from a hand at `wrist`. */
export function cornerFor(side: Side, wrist: THREE.Vector3, camera: THREE.PerspectiveCamera, out = new THREE.Vector3()): THREE.Vector3 {
  const s = sideSign(side);
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // The wrist in the picture (−1…1, its own side positive), and on from it through the corner.
  out.copy(wrist).sub(camera.position).applyQuaternion(tmp.q.copy(camera.quaternion).invert());
  const from = Math.max(0.05, -out.z);
  const dx = LEAVES - Math.min(INSIDE, (out.x * s) / (from * tan * camera.aspect));
  const dy = -1 - Math.max(-INSIDE, out.y / (from * tan));
  const past = PAST / Math.hypot(dx, dy);
  const depth = from * NEARNESS;
  const up = tan * depth;
  return out.set(s * (LEAVES + dx * past) * up * camera.aspect, (-1 + dy * past) * up, -depth).applyQuaternion(camera.quaternion).add(camera.position);
}

const tmp = { q: new THREE.Quaternion(), axis: new THREE.Vector3(), arm: new THREE.Vector3(), to: new THREE.Vector3(), cross: new THREE.Vector3() };
const clamp = THREE.MathUtils.clamp;

/** The hand stops turning this far short (radians) and the wrist bends the rest, as a person's would: what it holds stays in sight beside it, not behind it. */
const WRIST = 0.35;

/**
 * How far (radians) the hand turns about its grip's `turn` axis so the
 * forearm points as near as it can to the corner, with the tool at `at`,
 * turned `q`. 0 for a grip that only fits one way.
 */
export function turnToward(grip: FittedGrip, at: THREE.Vector3, q: THREE.Quaternion, camera: THREE.PerspectiveCamera): number {
  const turn = grip.turn;
  if (!turn) return 0;
  const axis = tmp.axis.copy(turn.axis).applyQuaternion(q);
  // The forearm runs back from the wrist along the hand's +y.
  const arm = tmp.arm.set(0, 1, 0).applyQuaternion(fitOf(grip).q).applyQuaternion(q).projectOnPlane(axis);
  const to = cornerFor(grip.side, at, camera, tmp.to).sub(at).projectOnPlane(axis);
  if (arm.lengthSq() < 1e-6 || to.lengthSq() < 1e-6) return 0;
  const angle = Math.atan2(tmp.cross.crossVectors(arm, to).dot(axis), arm.dot(to));
  const past = Math.sign(angle) * Math.max(0, Math.abs(angle) - WRIST);
  return clamp(past, turn.min ?? -Math.PI, turn.max ?? Math.PI);
}

/** Where a grip puts the hand in its tool's space (worked out once per grip). */
const fits = new WeakMap<FittedGrip, { q: THREE.Quaternion; back: THREE.Quaternion; wrist: THREE.Vector3 }>();
function fitOf(grip: FittedGrip) {
  let fit = fits.get(grip);
  if (!fit) {
    const { q, wrist } = handInTool(grip);
    fits.set(grip, (fit = { q, back: q.clone().invert(), wrist }));
  }
  return fit;
}

type Placed = { position: THREE.Vector3; quaternion: THREE.Quaternion };
const work = { at: new THREE.Vector3(), q: new THREE.Quaternion(), pivot: new THREE.Vector3(), turned: new THREE.Quaternion(), axis: new THREE.Vector3() };

/**
 * Turns a hand that's holding something (already placed by its grip) round
 * it, toward its corner. The tool stays exactly where it is, `carried` too
 * (the thing drawn in the hand, a child of it). `working` is 0 … 1 as the
 * hand goes from rest to the tool, and `scale` the size it's drawn at.
 */
export function reachRound(grip: FittedGrip, hand: Placed, scale: number, working: number, camera: THREE.PerspectiveCamera, carried?: THREE.Object3D | null) {
  const fit = fitOf(grip);
  const { at, q, pivot, turned } = work;
  q.copy(hand.quaternion).multiply(fit.back);
  at.copy(fit.wrist).multiplyScalar(-scale).applyQuaternion(q).add(hand.position);
  const angle = turnToward(grip, at, q, camera) * working;
  if (grip.turn && angle) {
    turned.setFromAxisAngle(work.axis.copy(grip.turn.axis).applyQuaternion(q), angle);
    pivot.set(0, 0, 0);
    if (grip.turn.through) pivot.copy(grip.turn.through).multiplyScalar(scale).applyQuaternion(q);
    pivot.add(at);
    hand.position.sub(pivot).applyQuaternion(turned).add(pivot);
    hand.quaternion.premultiply(turned);
  }
  if (carried) {
    const back = turned.copy(hand.quaternion).invert();
    carried.position.copy(at).sub(hand.position).applyQuaternion(back).divideScalar(scale);
    carried.quaternion.copy(back).multiply(q);
  }
}

/** Further than this (meters) from its corner, an arm is longer than a real one: it fades out little by little on the way there. */
const REACH = 0.4;

/**
 * The forearm for a hand: which way it runs (in the hand's space), how long
 * it is, and how far it fades (0 solid all the way: it leaves the screen; 1
 * fades out on the way to the corner). `show` is 0 when the sleeve would only
 * be in the way: with the hand itself out of the picture (the arm would cross
 * a close-up, such as the burette's scale). `near` is 0 … 1 for how much of
 * the whole hand and arm shows as it comes right up to the eyes (putting on
 * goggles), where it would fill the screen. `working` is 0 for a hand at rest
 * (the arm runs straight back from it, off the screen) … 1 out at work.
 */
export function forearm(side: Side, hand: Placed, scale: number, working: number, camera: THREE.PerspectiveCamera, out: { q: THREE.Quaternion; length: number; fade: number; show: number; near: number }) {
  const to = cornerFor(side, hand.position, camera, tmp.to).sub(hand.position);
  const far = to.length() / scale;
  to.normalize().applyQuaternion(tmp.q.copy(hand.quaternion).invert());
  out.q.setFromUnitVectors(UP, to);
  out.q.slerp(IDENTITY, 1 - working);
  out.length = far + 0.12;
  out.fade = THREE.MathUtils.smoothstep(far, REACH - 0.1, REACH);
  const seen = tmp.axis.copy(hand.position).sub(camera.position).applyQuaternion(tmp.q.copy(camera.quaternion).invert());
  const depth = -seen.z;
  const up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(depth, 1e-3);
  const off = Math.max(Math.abs(seen.x) / (up * camera.aspect), Math.abs(seen.y) / up);
  out.near = THREE.MathUtils.smoothstep(depth / scale, 0.3, 0.42);
  out.show = (1 - working * THREE.MathUtils.smoothstep(off, 1, 1.25)) * out.near;
  return out;
}
const UP = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Quaternion();
