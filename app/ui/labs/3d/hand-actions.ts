import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { FLASK_RIM_Y, TILE_TOP } from "./geometry";
import { ASIDE, FUNNEL_TOP, HCL_AT, NAOH_AT, UNDER } from "./bench-layout";

// The right hand's short actions at the bench: putting on the goggles,
// adding indicator, filling the burette from the NaOH bottle and pipetting
// the acid into the flask. Each is a timed path of keyframes; the page makes
// the change in the lab (goggles on, indicator in, …) at `commit`, so it
// happens when the hand does it.
//
// Keyframes say where the thing in the hand is (its base, and which way is
// up), not the wrist: the hand holds it with a fixed grip, so the wrist
// follows. That keeps a bottle upright, or tips it about its mouth, however
// the hand has to turn to do it.

export type HandActionKind = "goggles" | "indicator" | "naoh" | "hcl";
export type HandAction = { kind: HandActionKind; indicator?: IndicatorId; startedAt: number };

/** Seconds from the start: when the thing is in the hand, when the change happens, when the hand is back. */
export const ACTION_TIMES: Record<HandActionKind, { carry: [number, number]; commit: number; end: number }> = {
  goggles: { carry: [0.75, 1.95], commit: 1.85, end: 2.6 },
  indicator: { carry: [0.7, 3.55], commit: 2.25, end: 4.1 },
  naoh: { carry: [0.75, 4.35], commit: 2.8, end: 4.9 },
  hcl: { carry: [0.55, 4.55], commit: 3.1, end: 4.8 },
};

/** Camera framings an action uses: [from, to, shot] in seconds (otherwise the current view). */
export type Shot = "goggles" | "bottles" | "fill" | "pipette";
export const ACTION_SHOTS: Record<HandActionKind, [number, number, Shot][]> = {
  goggles: [[0, 1.05, "goggles"]],
  indicator: [],
  naoh: [
    [0, 1.15, "bottles"],
    [1.15, 3.6, "fill"],
    [3.6, 4.7, "bottles"],
  ],
  hcl: [[0, 4.6, "pipette"]],
};
/** The framing for this moment of an action, if any. */
export function actionShot(a: HandAction | null, now = performance.now()): Shot | null {
  if (!a) return null;
  const t = actionElapsed(a, now);
  return ACTION_SHOTS[a.kind].find(([from, to]) => t >= from && t < to)?.[2] ?? null;
}

/** Elapsed seconds of an action (performance.now() based). */
export const actionElapsed = (a: HandAction, now = performance.now()) => (now - a.startedAt) / 1000;
/** The thing is in the hand (so hide the one on the bench). */
export const carrying = (a: HandAction | null, kind: HandActionKind, now = performance.now()) => {
  if (!a || a.kind !== kind) return false;
  const t = actionElapsed(a, now);
  return t >= ACTION_TIMES[kind].carry[0] && t < ACTION_TIMES[kind].carry[1];
};

/** Where the carried thing is: world space, or camera space (drawn close and scaled down, like the resting hands). */
export type PropPose = { p: THREE.Vector3; q: THREE.Quaternion; space: "world" | "camera" };
export type Key = { t: number; pose: PropPose | "idle"; curl: number };

const Q = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const upright = Q();
const world = (p: THREE.Vector3, q = upright): PropPose => ({ p, q, space: "world" });
const up = (p: THREE.Vector3, dy: number) => p.clone().add(new THREE.Vector3(0, dy, 0));

/** A bottle tipped by `a` (toward −x) with its mouth, `h` above its base, at `mouth`. */
function pouring(mouth: THREE.Vector3, h: number, a: number): PropPose {
  const axis = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
  return world(mouth.clone().addScaledVector(axis, -h), Q(0, 0, a));
}

/** The grip: where the thing sits in the hand (hand space; the hand's back is +x, fingers −y) and how it's turned. */
export type Grip = { offset: THREE.Vector3; rotation: THREE.Quaternion };

/** The keyframes of an action, given where the indicator bottle is. */
export function actionKeys(a: HandAction, indicatorAt: THREE.Vector3): Key[] {
  switch (a.kind) {
    case "goggles": {
      // They lie lens away from the student, as they'll be worn, so the hand
      // takes them by the right arm and lifts them straight to the eyes.
      const from = GOGGLES_PICK.clone();
      const lying = Q(0, GOGGLES_YAW, 0);
      // Camera space: the lens front faces away from the eye (−z).
      const worn = Q(0, Math.PI, 0);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.55, pose: world(up(from, 0.04), lying), curl: 0.15 },
        { t: 0.75, pose: world(from, lying), curl: 0.8 },
        { t: 1.0, pose: world(up(from, 0.1), lying), curl: 0.8 },
        // Up in front of the face, a little low, then onto the eyes (the origin is the lens's lower edge).
        { t: 1.5, pose: { p: new THREE.Vector3(0.01, -0.11, -0.42), q: worn, space: "camera" }, curl: 0.8 },
        { t: 1.9, pose: { p: new THREE.Vector3(0, -0.035, -0.15), q: worn, space: "camera" }, curl: 0.8 },
        { t: 2.6, pose: "idle", curl: 0 },
      ];
    }
    case "indicator": {
      // The dropper comes out of its bottle, goes over the flask (beside the burette tip) and gives two drops.
      const tip = indicatorAt.clone().add(new THREE.Vector3(0, 0.045, 0));
      const over = new THREE.Vector3(0.012, TILE_TOP + FLASK_RIM_Y + 0.012, 0.014).add(UNDER).setY(TILE_TOP + FLASK_RIM_Y + 0.012);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.5, pose: world(up(tip, 0.03)), curl: 0.2 },
        { t: 0.7, pose: world(tip), curl: 0.8 },
        { t: 1.0, pose: world(up(tip, 0.09)), curl: 0.8 },
        { t: 1.6, pose: world(up(over, 0.05)), curl: 0.8 },
        { t: 1.85, pose: world(over), curl: 0.8 },
        // Squeeze, squeeze.
        { t: 2.05, pose: world(over), curl: 1 },
        { t: 2.2, pose: world(over), curl: 0.8 },
        { t: 2.4, pose: world(over), curl: 1 },
        { t: 2.6, pose: world(over), curl: 0.8 },
        { t: 2.85, pose: world(up(over, 0.06)), curl: 0.8 },
        { t: 3.3, pose: world(up(tip, 0.06)), curl: 0.8 },
        { t: 3.5, pose: world(tip), curl: 0.8 },
        { t: 3.65, pose: world(up(tip, 0.02)), curl: 0.2 },
        { t: 4.1, pose: "idle", curl: 0 },
      ];
    }
    case "naoh": {
      const from = NAOH_AT.clone();
      const mouth = new THREE.Vector3(0.006, FUNNEL_TOP + 0.016, 0);
      const h = 0.19;
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.55, pose: world(up(from, 0.02).add(new THREE.Vector3(0.03, 0, 0.03))), curl: 0.1 },
        { t: 0.8, pose: world(from), curl: 0.7 },
        { t: 1.1, pose: world(up(from, 0.12)), curl: 0.7 },
        { t: 1.9, pose: pouring(mouth.clone().add(new THREE.Vector3(0.05, 0.06, 0)), h, 0.3), curl: 0.7 },
        { t: 2.3, pose: pouring(mouth, h, 1.85), curl: 0.7 },
        { t: 3.1, pose: pouring(mouth, h, 1.95), curl: 0.7 },
        { t: 3.45, pose: pouring(mouth.clone().add(new THREE.Vector3(0.05, 0.05, 0)), h, 0.4), curl: 0.7 },
        { t: 4.1, pose: world(up(from, 0.05)), curl: 0.7 },
        { t: 4.3, pose: world(from), curl: 0.7 },
        { t: 4.45, pose: world(up(from, 0.01).add(new THREE.Vector3(0.03, 0, 0.03))), curl: 0.1 },
        { t: 4.9, pose: "idle", curl: 0 },
      ];
    }
    case "hcl": {
      // A 25 mL pipette: its tip into the acid (drawn up to the mark), then into the flask (run out).
      const inBottle = HCL_AT.clone().setY(0.07);
      const inFlask = ASIDE.clone().setY(0.105);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.45, pose: world(up(inBottle, 0.15)), curl: 0.6 },
        { t: 0.7, pose: world(inBottle), curl: 0.8 },
        { t: 1.5, pose: world(inBottle), curl: 0.8 },
        { t: 1.9, pose: world(up(inBottle, 0.15)), curl: 0.8 },
        { t: 2.6, pose: world(up(inFlask, 0.11)), curl: 0.8 },
        { t: 2.9, pose: world(inFlask), curl: 0.8 },
        { t: 3.8, pose: world(inFlask), curl: 0.8 },
        { t: 4.15, pose: world(up(inFlask, 0.12)), curl: 0.8 },
        { t: 4.8, pose: "idle", curl: 0 },
      ];
    }
  }
}

/** Where the hand takes the goggles from (the lens's center, on the bench). */
// Toward the back of the bench, clear of Salty's dialogue panel in the corner of the screen.
export const GOGGLES_PICK = new THREE.Vector3(-0.47, 0, -0.06);
/** How they lie there: lens away from the student (as they're worn), turned a little so the arms read in three-quarter view. */
export const GOGGLES_YAW = Math.PI - 0.5;

/**
 * How each thing sits in the hand (hand space). Bottles, the dropper and the
 * pipette are held upright in a palm that faces left, fingers forward; the
 * goggles hang from a palm-down hand by their brow bar.
 */
export const GRIPS: Record<HandActionKind, { hand: { fingers: THREE.Vector3; back: THREE.Vector3 }; offset: THREE.Vector3 }> = {
  naoh: { hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) }, offset: new THREE.Vector3(-0.058, -0.085, 0.078) },
  hcl: { hand: { fingers: new THREE.Vector3(-0.35, 0, -0.94), back: new THREE.Vector3(0.94, 0, -0.35) }, offset: new THREE.Vector3(-0.024, -0.07, 0.36) },
  indicator: { hand: { fingers: new THREE.Vector3(-0.35, -0.2, -0.92), back: new THREE.Vector3(0.94, 0, -0.35) }, offset: new THREE.Vector3(-0.022, -0.075, 0.085) },
  goggles: gogglesGrip(),
};

/**
 * The goggles are held by the arm on the student's right, just behind the
 * hinge, as you'd pick up glasses: fingers pointing forward along the arm
 * (a little up), palm in toward the lens and turned down over the arm, so
 * the forearm runs down and back toward the body.
 */
function gogglesGrip() {
  // Goggles' own space: lens front +z, bench y = 0; −x is the end on the wearer's right.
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
