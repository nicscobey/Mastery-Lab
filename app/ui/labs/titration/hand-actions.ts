import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { ASIDE, FUNNEL_TOP, HCL_AT, NAOH_AT, UNDER } from "./bench-layout";
import { DROPPER_PINCH, SQUEEZE_DROPPER, overMouth } from "../equipment/dropper/index";
import { FLASK_EQUIPMENT } from "../equipment/flask/index";
import { GOGGLES_PINCH } from "../equipment/goggles/index";
import { PIPETTE_POWER } from "../equipment/pipette/index";
import { REAGENT_BOTTLE_POWER } from "../equipment/reagent-bottle/index";
import { heldGrip, type FittedGrip } from "./grips";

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
/** `speed`: how much faster than full length it plays (repeats are faster; shell/use-actions.ts). */
export type HandAction = { kind: HandActionKind; indicator?: IndicatorId; startedAt: number; speed?: number };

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

/**
 * Test-script hook, like the camera's __labCam: `window.__labAction =
 * { kind, indicator, at }` shows that action held at `at` seconds, whatever
 * the lab is doing (e2e/30-lab-grips.spec.ts photographs the dropper grip
 * this way). Read every frame by what draws the action.
 */
type ActionHook = { kind: HandActionKind; indicator?: IndicatorId; at: number };
let hooked: { from: ActionHook; action: HandAction } | null = null;
export function shownAction(action: HandAction | null, now = performance.now()): HandAction | null {
  if (typeof window === "undefined") return action;
  const hook = (window as unknown as { __labAction?: ActionHook }).__labAction;
  if (!hook) return action;
  if (hooked?.from !== hook) hooked = { from: hook, action: { kind: hook.kind, indicator: hook.indicator, startedAt: 0 } };
  hooked.action.startedAt = now - hook.at * 1000;
  return hooked.action;
}

/** Ease in and out (0…1), as the hands move between keyframes. */
export const smooth = (k: number) => k * k * (3 - 2 * k);

/** Seconds into the action, at full length (a faster repeat gets through them sooner). */
export const actionElapsed = (a: HandAction, now = performance.now()) => ((now - a.startedAt) / 1000) * (a.speed ?? 1);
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
      // The dropper comes out of its bottle (from where it sits, so it doesn't
      // jump when the hand takes it), goes into the flask's mouth beside the
      // burette tip, leaning out from the burette so the bulb and the fingers
      // pinching it clear the stopcock and the tube, and gives two drops.
      // It goes in and out along its own length.
      const seated = indicatorAt.clone().add(DROPPER_SEAT);
      const above = up(seated, DROPPER_LIFT);
      const lean = DROPPER_LEAN.q;
      const back = (d: number) => world(DROPPER_OVER.clone().addScaledVector(DROPPER_LEAN.axis, d), lean);
      const over = world(DROPPER_OVER, lean);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.5, pose: world(up(seated, 0.03)), curl: 0.2 },
        { t: 0.7, pose: world(seated), curl: 0.8 },
        { t: 1.0, pose: world(above), curl: 0.8 },
        { t: 1.6, pose: back(0.05), curl: 0.8 },
        { t: 1.85, pose: over, curl: 0.8 },
        // Squeeze, squeeze.
        { t: 2.05, pose: over, curl: 1 },
        { t: 2.2, pose: over, curl: 0.8 },
        { t: 2.4, pose: over, curl: 1 },
        { t: 2.6, pose: over, curl: 0.8 },
        { t: 2.85, pose: back(0.06), curl: 0.8 },
        { t: 3.3, pose: world(above), curl: 0.8 },
        { t: 3.5, pose: world(seated), curl: 0.8 },
        { t: 3.65, pose: world(up(seated, 0.02)), curl: 0.2 },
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
        // In front of the burette on the way over, so the wrist doesn't pass through its tube.
        { t: 1.5, pose: world(new THREE.Vector3(0.03, mouth.y - 0.12, 0.12)), curl: 0.7 },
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

/** The dropper's seat, lift and lean (equipment/dropper: `squeeze-dropper`'s parameters). */
export const DROPPER_SEAT = SQUEEZE_DROPPER.seat;
export const DROPPER_LIFT = SQUEEZE_DROPPER.lift;
/** Over the flask under the burette: from the flask's declared `mouth` port (equipment/flask), not a fixed point. */
const OVER_FLASK = overMouth(UNDER.clone().add(FLASK_EQUIPMENT.ports.mouth));
export const DROPPER_OVER = OVER_FLASK.at;
export const DROPPER_LEAN = OVER_FLASK.lean;

/** Where the hand takes the goggles from (the lens's center, on the bench). */
// Toward the back of the bench, clear of Salty's dialogue panel in the corner of the screen.
export const GOGGLES_PICK = new THREE.Vector3(-0.47, 0, -0.06);
/** How they lie there: lens away from the student (as they're worn), turned a little so the arms read in three-quarter view. */
export const GOGGLES_YAW = Math.PI - 0.5;

export { DROPPER_GRIP_TURN } from "../equipment/dropper/index";

/**
 * How each thing sits in the hand (hand space): each tool's fitted grip
 * (equipment/<tool>/index.ts, hands/grips.ts).
 */
/** Each action's grip on what it carries. */
export const ACTION_GRIPS: Record<HandActionKind, FittedGrip> = { naoh: REAGENT_BOTTLE_POWER, hcl: PIPETTE_POWER, indicator: DROPPER_PINCH, goggles: GOGGLES_PINCH };
export const GRIPS: Record<HandActionKind, { hand: { fingers: THREE.Vector3; back: THREE.Vector3 }; offset: THREE.Vector3 }> = {
  naoh: heldGrip(REAGENT_BOTTLE_POWER),
  hcl: heldGrip(PIPETTE_POWER),
  indicator: heldGrip(DROPPER_PINCH),
  goggles: heldGrip(GOGGLES_PINCH),
};
