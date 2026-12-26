import * as THREE from "three";
import { BEAKER_250, BEAKER_POWER } from "../equipment/beaker/index";
import { CYLINDER_100, CYLINDER_POWER } from "../equipment/graduated-cylinder/index";
import { GOGGLES_PINCH } from "../equipment/goggles/index";
import { METAL_SAMPLE_POWER } from "../equipment/metal-sample/index";
import { WASH_BOTTLE, WASH_BOTTLE_POWER } from "../equipment/wash-bottle/index";
import { heldGrip, type FittedGrip } from "../shell/hands/grips";
import { Q, actionElapsed, up, world, type Key, type PropPose } from "../shell/hands/keyframes";
import { CYLINDER_MOUTH, GOGGLES_YAW, PAN_TOP, SPOTS, WASH_BOTTLE_YAW, dishSpot } from "./bench-layout";

// The right hand's actions on the density bench (docs/labs/unified-lab-ux.md:
// fitted hands for the cylinder, beaker, wash bottle and samples). Each is a
// timed path of keyframes saying where the thing in the hand is; the page
// makes the change in the lab at `commit`, so it happens when the hand does
// it. The tare key and the weigh boat are pressed and moved without a hand.

export type DensityActionKind = "goggles" | "to_balance" | "slide" | "drop" | "pour" | "squeeze" | "empty" | "dry";

/**
 * An action as it plays: what, when it started, how much faster than full
 * length (repeats are faster: shell/use-actions.ts), and, for a sample,
 * which one, where it stood and its length.
 */
export type DensityHandAction = {
  kind: DensityActionKind;
  startedAt: number;
  speed?: number;
  sample?: number;
  /** Where the sample stood when the hand took it (the center of its base). */
  from?: THREE.Vector3;
};

/** Seconds from the start: when the thing is in the hand, when the change happens, when the hand is back. */
export const ACTION_TIMES: Record<DensityActionKind, { carry: [number, number]; commit: number; end: number }> = {
  goggles: { carry: [0.75, 1.95], commit: 1.85, end: 2.6 },
  to_balance: { carry: [0.55, 2.0], commit: 2.0, end: 2.5 },
  slide: { carry: [0.55, 2.6], commit: 2.6, end: 3.1 },
  drop: { carry: [0.55, 1.9], commit: 1.9, end: 2.9 },
  pour: { carry: [0.55, 3.0], commit: 1.8, end: 3.4 },
  squeeze: { carry: [0.55, 2.7], commit: 1.75, end: 3.1 },
  empty: { carry: [0.55, 3.3], commit: 1.7, end: 3.7 },
  dry: { carry: [0.55, 2.4], commit: 2.4, end: 2.9 },
};

/** When water is running out of what the hand holds, seconds from the start (water.tsx draws it). */
export const RUNNING: Partial<Record<DensityActionKind, [number, number][]>> = {
  pour: [[1.7, 2.45]],
  squeeze: [
    [1.5, 1.7],
    [1.9, 2.1],
  ],
  empty: [[1.65, 2.4]],
};

/** Seconds after the sample is let go that it meets the water, and how long the drops fly. */
export const SPLASH = { after: 0.12, lasts: 0.75 };

/**
 * Where the camera goes for part of an action (seconds from the start), as
 * titration's (titration/hand-actions.ts): in close enough to see the hand
 * do it, then back to the bench.
 */
export type Shot = "goggles" | "at_cylinder" | "samples";
export const ACTION_SHOTS: Record<DensityActionKind, [number, number, Shot][]> = {
  goggles: [[0, 1.05, "goggles"]],
  to_balance: [[0, 2.2, "samples"]],
  slide: [
    [0, 0.8, "samples"],
    [0.8, 2.9, "at_cylinder"],
  ],
  drop: [
    [0, 0.8, "samples"],
    [0.8, 2.75, "at_cylinder"],
  ],
  pour: [[0, 2.7, "at_cylinder"]],
  squeeze: [[0, 2.4, "at_cylinder"]],
  empty: [[0, 2.7, "at_cylinder"]],
  dry: [],
};
/** The framing for this moment of an action, if any. */
export function actionShot(a: DensityHandAction | null, now = performance.now()): Shot | null {
  if (!a) return null;
  const t = actionElapsed(a, now);
  return ACTION_SHOTS[a.kind].find(([from, to]) => t >= from && t < to)?.[2] ?? null;
}

/** Each action's grip on what it carries (each tool's fitted grip, measured in hand-fit.test.ts). */
export const ACTION_GRIPS: Record<DensityActionKind, FittedGrip> = {
  goggles: GOGGLES_PINCH,
  to_balance: METAL_SAMPLE_POWER,
  slide: METAL_SAMPLE_POWER,
  drop: METAL_SAMPLE_POWER,
  dry: METAL_SAMPLE_POWER,
  pour: BEAKER_POWER,
  squeeze: WASH_BOTTLE_POWER,
  empty: CYLINDER_POWER,
};
export const GRIPS = Object.fromEntries(Object.entries(ACTION_GRIPS).map(([k, g]) => [k, heldGrip(g)])) as Record<DensityActionKind, ReturnType<typeof heldGrip>>;

/** What the hand carries in each action (each drawn once in the hand, density-hands.tsx). */
export type Carried = "goggles" | "sample" | "beaker" | "washBottle" | "cylinder";
export const CARRIES: Record<DensityActionKind, Carried> = {
  goggles: "goggles",
  to_balance: "sample",
  slide: "sample",
  drop: "sample",
  dry: "sample",
  pour: "beaker",
  squeeze: "washBottle",
  empty: "cylinder",
};

/** The thing is in the hand (so hide the one on the bench). */
export const carrying = (a: DensityHandAction | null, now = performance.now()) => {
  if (!a) return false;
  const t = actionElapsed(a, now);
  return t >= ACTION_TIMES[a.kind].carry[0] && t < ACTION_TIMES[a.kind].carry[1];
};

/**
 * Test-script hook, as titration's: `window.__labAction = { kind, sample, at }`
 * shows that action held at `at` seconds (e2e/36-density-lab.spec.ts
 * photographs the grips this way). Read every frame by what draws it.
 */
type ActionHook = { kind: DensityActionKind; sample?: number; from?: number[]; at: number };
let hooked: { from: ActionHook; action: DensityHandAction } | null = null;
export function shownAction(action: DensityHandAction | null, now = performance.now()): DensityHandAction | null {
  if (typeof window === "undefined") return action;
  const hook = (window as unknown as { __labAction?: ActionHook }).__labAction;
  if (!hook) return action;
  if (hooked?.from !== hook) {
    const from = hook.from ? new THREE.Vector3(...hook.from) : SPOTS.dish.clone().setY(0.002);
    hooked = { from: hook, action: { kind: hook.kind, sample: hook.sample, from, startedAt: 0 } };
  }
  hooked.action.startedAt = now - hook.at * 1000;
  return hooked.action;
}

/** Where the cylinder's lip is as it's poured out: over the sink. */
export const SINK_LIP = SPOTS.sink.clone().setY(0.24);

/** A thing tipped by `a` (toward −x, about z) so that its point `lip` (its own space) is at `at`. */
function tipped(lip: THREE.Vector3, at: THREE.Vector3, a: number, yaw = 0): PropPose {
  const q = Q(0, yaw, 0).multiply(Q(0, 0, a));
  return world(at.clone().sub(lip.clone().applyQuaternion(q)), q);
}

/**
 * Which way a thing is tipped to pour (turned about the vertical from straight
 * left, toward the student): square to an arm coming from the lower right, so
 * the wrist stays close to straight.
 */
const POUR_YAW = 0.6;
const EMPTY_YAW = 0.35;

/** Over the cylinder's mouth, a sample's base `dy` above it (upright, or leaning toward the student by `lean`). */
const overMouth = (dy: number, lean = 0) => world(up(CYLINDER_MOUTH, dy), Q(lean, 0, 0));

/** The keyframes of an action. */
export function actionKeys(a: DensityHandAction): Key[] {
  const hold = ACTION_GRIPS[a.kind].holdCurl;
  const from = a.from ?? SPOTS.dish.clone();
  switch (a.kind) {
    case "goggles": {
      // As titration's: taken by the right arm and lifted straight to the eyes.
      const at = SPOTS.goggles.clone();
      const lying = Q(0, GOGGLES_YAW, 0);
      const worn = Q(0, Math.PI, 0);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.55, pose: world(up(at, 0.04), lying), curl: 0.15 },
        { t: 0.75, pose: world(at, lying), curl: 0.8 },
        { t: 1.0, pose: world(up(at, 0.1), lying), curl: 0.8 },
        { t: 1.5, pose: { p: new THREE.Vector3(0.01, -0.11, -0.42), q: worn, space: "camera" }, curl: 0.8 },
        { t: 1.9, pose: { p: new THREE.Vector3(0, -0.035, -0.15), q: worn, space: "camera" }, curl: 0.8 },
        { t: 2.6, pose: "idle", curl: 0 },
      ];
    }
    case "to_balance": {
      // Into the weigh boat on the pan, standing.
      const on = PAN_TOP.clone().setY(PAN_TOP.y + 0.002);
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(from, 0.03)), curl: 0.2 },
        { t: 0.55, pose: world(from), curl: hold },
        { t: 0.85, pose: world(up(from, 0.11)), curl: hold },
        { t: 1.5, pose: world(up(on, 0.09)), curl: hold },
        { t: 1.9, pose: world(on), curl: hold },
        { t: 2.0, pose: world(on), curl: 0.2 },
        { t: 2.5, pose: "idle", curl: 0 },
      ];
    }
    case "slide": {
      // The cylinder's mouth, leaning: in at a slant along the glass, then let go to slide down it.
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(from, 0.03)), curl: 0.2 },
        { t: 0.55, pose: world(from), curl: hold },
        { t: 0.85, pose: world(up(from, 0.12)), curl: hold },
        { t: 1.5, pose: overMouth(0.06, -0.35), curl: hold },
        { t: 2.1, pose: overMouth(-0.035, -0.18), curl: hold },
        { t: 2.5, pose: overMouth(-0.05, 0), curl: hold },
        { t: 2.6, pose: overMouth(-0.05, 0), curl: 0.2 },
        { t: 3.1, pose: "idle", curl: 0 },
      ];
    }
    case "drop": {
      // Held straight over the mouth, and let go.
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(from, 0.03)), curl: 0.2 },
        { t: 0.55, pose: world(from), curl: hold },
        { t: 0.85, pose: world(up(from, 0.12)), curl: hold },
        { t: 1.5, pose: overMouth(0.04), curl: hold },
        { t: 1.85, pose: overMouth(0.04), curl: hold },
        { t: 1.9, pose: overMouth(0.04), curl: 0.2 },
        { t: 2.4, pose: "idle", curl: 0 },
      ];
    }
    case "dry": {
      // Patted dry on the towel, then back into the dish.
      const dish = dishSpot(a.sample ?? 1);
      const pat = (dx: number) => world(up(from, 0.004).add(new THREE.Vector3(dx, 0, 0)));
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(from, 0.03)), curl: 0.2 },
        { t: 0.55, pose: world(from), curl: hold },
        { t: 0.8, pose: pat(-0.03), curl: hold },
        { t: 1.05, pose: pat(0.03), curl: hold },
        { t: 1.3, pose: pat(-0.02), curl: hold },
        { t: 1.6, pose: world(up(from, 0.1)), curl: hold },
        { t: 2.1, pose: world(up(dish, 0.08)), curl: hold },
        { t: 2.35, pose: world(dish), curl: hold },
        { t: 2.4, pose: world(dish), curl: 0.2 },
        { t: 2.9, pose: "idle", curl: 0 },
      ];
    }
    case "pour": {
      // The beaker's rim (toward the cylinder) over the mouth, tipped until the water runs.
      const at = SPOTS.beaker.clone();
      const lip = new THREE.Vector3(-BEAKER_250.rOuter, BEAKER_250.h, 0);
      // Just inside the mouth's edge nearest the beaker, a little above it.
      const over = up(CYLINDER_MOUTH, 0.006).add(new THREE.Vector3(0.004, 0, 0));
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(at, 0.02)), curl: 0.2 },
        { t: 0.55, pose: world(at), curl: hold },
        { t: 0.9, pose: world(up(at, 0.15)), curl: hold },
        { t: 1.35, pose: tipped(lip, up(over, 0.04), 0.5, POUR_YAW), curl: hold },
        { t: 1.75, pose: tipped(lip, over, 1.45, POUR_YAW), curl: hold },
        { t: 2.35, pose: tipped(lip, over, 1.55, POUR_YAW), curl: hold },
        { t: 2.65, pose: tipped(lip, up(over, 0.04), 0.4, POUR_YAW), curl: hold },
        { t: 2.95, pose: world(up(at, 0.02)), curl: hold },
        { t: 3.0, pose: world(at), curl: 0.2 },
        { t: 3.4, pose: "idle", curl: 0 },
      ];
    }
    case "squeeze": {
      // From the right, side on to the student: the nozzle turned toward the
      // cylinder (-x) and tipped over the mouth; squeezed twice, then back.
      const at = SPOTS.washBottle.clone();
      const onBench = Q(0, WASH_BOTTLE_YAW, 0);
      const tip = new THREE.Vector3(0, WASH_BOTTLE.h + WASH_BOTTLE.capH + 0.035, 0.055);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0.55, "ZYX"));
      const base = up(CYLINDER_MOUTH, 0.015).sub(tip.clone().applyQuaternion(q));
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(at, 0.02), onBench), curl: 0.2 },
        { t: 0.55, pose: world(at, onBench), curl: hold },
        { t: 0.9, pose: world(up(at, 0.12), onBench), curl: hold },
        { t: 1.35, pose: world(base, q), curl: hold },
        { t: 1.55, pose: world(base, q), curl: hold + 0.06 },
        { t: 1.75, pose: world(base, q), curl: hold },
        { t: 1.95, pose: world(base, q), curl: hold + 0.06 },
        { t: 2.15, pose: world(base, q), curl: hold },
        { t: 2.6, pose: world(up(at, 0.03), onBench), curl: hold },
        { t: 2.7, pose: world(at, onBench), curl: 0.2 },
        { t: 3.1, pose: "idle", curl: 0 },
      ];
    }
    case "empty": {
      // Lifted, and tipped out over the sink at the back of the bench, then back.
      const at = SPOTS.cylinder.clone();
      const lip = new THREE.Vector3(-CYLINDER_100.rOuter, CYLINDER_100.topY, 0);
      const out = SINK_LIP.clone();
      return [
        { t: 0, pose: "idle", curl: 0 },
        { t: 0.4, pose: world(up(at, 0.02)), curl: 0.2 },
        { t: 0.55, pose: world(at), curl: hold },
        { t: 0.95, pose: world(up(at, 0.12)), curl: hold },
        { t: 1.45, pose: tipped(lip, up(out, 0.05), 0.6, EMPTY_YAW), curl: hold },
        { t: 1.85, pose: tipped(lip, out, 2.0, EMPTY_YAW), curl: hold },
        { t: 2.35, pose: tipped(lip, out, 2.1, EMPTY_YAW), curl: hold },
        { t: 2.8, pose: world(up(at, 0.08)), curl: hold },
        { t: 3.25, pose: world(at), curl: hold },
        { t: 3.3, pose: world(at), curl: 0.2 },
        { t: 3.7, pose: "idle", curl: 0 },
      ];
    }
  }
}

export { actionElapsed };
