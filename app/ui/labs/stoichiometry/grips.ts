import * as THREE from "three";
import { latheDistance } from "../shell/hands/fit";
import { ALL_ROUND, type FittedGrip } from "../shell/hands/grips";
import { ACID_BOTTLE, DISH } from "./bench-layout";

// How the hand holds this bench's own things (docs/labs/lab-framework.md §9),
// and each one's shape to measure the glove against. Fitted by measuring:
// lib/labs/stoichiometry/test/hand-fit.test.ts. No React.

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The dish's section (radius, height), round its outside and back along its inside. */
export const DISH_OUTLINE: [number, number][] = [
  [0, 0],
  [DISH.foot, 0],
  [DISH.foot + 0.004, 0.003],
  [DISH.r * 0.82, DISH.h * 0.5],
  [DISH.r, DISH.h],
  [DISH.r - 0.0024, DISH.h],
  [DISH.r * 0.82 - 0.003, DISH.h * 0.52],
  [DISH.foot + 0.002, 0.0055],
  [0, 0.004],
];

/** By its rim: the thumb on the edge, the fingers under the wall. */
export const DISH_PINCH: FittedGrip = {
  tool: "evaporating-dish",
  family: "pinch",
  side: "right",
  holdCurl: 1,
  turn: ALL_ROUND,
  pose: {
    thumb: [0.64, 0.58, 0.654],
    thumbSwing: [0.494, 0.695, -0.431],
    index: [0, 0.443, 1.246, 0.319],
    middle: [0, 0.796, 1.044, 0.6264],
    ring: [0, 0.794, 1.134, 0.6804],
    pinky: [0, 0.791, 1.11, 0.666],
  },
  place: { kind: "held", hand: { fingers: v(-0.2826, -0.3607, -0.8888), back: v(-0.0843, 0.9323, -0.3516) }, offset: v(-0.0776, -0.1514, -0.0285) },
};

/** The scoop's handle, between the thumb and the index finger. */
export const SCOOP_PINCH: FittedGrip = {
  tool: "scoop",
  family: "pinch",
  side: "right",
  holdCurl: 1,
  pose: {
    thumb: [0.737, 0.68, 0.388],
    thumbSwing: [1.027, 0.809, -0.321],
    index: [0, 0.65, 1.045, 0.522],
    middle: [0, 0.654, 0.968, 0.5808],
    ring: [0, 0.658, 1.119, 0.6714],
    pinky: [0, 0.658, 1.347, 0.8082],
  },
  place: { kind: "held", hand: { fingers: v(-0.3321, -0.2845, -0.8993), back: v(0.3477, 0.8494, -0.3971) }, offset: v(-0.0823, -0.1345, -0.0843) },
};

/** The tongs, by their two arms, just short of the rings. */
export const TONGS_GRIP: FittedGrip = {
  tool: "tongs",
  family: "tongs",
  side: "right",
  holdCurl: 1,
  pose: {
    thumb: [0.759, 0.356, 0.356],
    thumbSwing: [1.104, 0.888, -0.247],
    index: [0, 0.328, 0.979, 0.864],
    middle: [0, 0.321, 1.032, 0.6192],
    ring: [0, 0.325, 1.011, 0.6066],
    pinky: [0, 0.327, 1.066, 0.6396],
  },
  place: { kind: "held", hand: { fingers: v(-0.717, -0.1228, -0.6861), back: v(-0.0939, 0.9924, -0.0794) }, offset: v(-0.0602, -0.2056, -0.1143) },
};

/** The acid bottle, round its body, to squeeze it. */
export const ACID_POWER: FittedGrip = {
  tool: "acid-bottle",
  family: "power",
  side: "right",
  holdCurl: 1,
  turn: ALL_ROUND,
  pose: {
    thumb: [0.313, 0.647, 0.318],
    thumbSwing: [1.425, 1.442, -0.843],
    index: [0, 0.472, 1.216, 0.7296],
    middle: [0, 0.722, 0.998, 0.5988],
    ring: [0, 0.595, 0.926, 0.5556],
    pinky: [0, 0.346, 0.776, 0.4656],
  },
  place: { kind: "held", hand: { fingers: v(-0.35, 0, -0.94), back: v(0.94, 0, -0.35) }, offset: v(-0.0575, -0.083, 0.046) },
};

// ---------------------------------------------------------------- the shapes

const capsule = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number) => new THREE.Line3(a, b).closestPointToPoint(p, true, v(0, 0, 0)).distanceTo(p) - r;
/** A flat steel bar lying along x at `at`, turned `yaw`. */
const bar = (p: THREE.Vector3, at: THREE.Vector3, long: number, yaw: number) => {
  const q = p.clone().sub(at).applyEuler(new THREE.Euler(0, -yaw, 0));
  const d = [Math.abs(q.x) - long / 2, Math.abs(q.y) - 0.002, Math.abs(q.z) - 0.00225];
  return Math.hypot(...d.map((x) => Math.max(x, 0))) + Math.min(0, Math.max(...d));
};
const ring = (p: THREE.Vector3, at: THREE.Vector3) => Math.hypot(Math.hypot(p.x - at.x, p.z - at.z) - 0.0105, p.y - at.y) - 0.0022;

/** Each thing's grip, and how far a point is from it (its own space, as bench-props.tsx draws it; negative inside). */
export const BENCH_GRIPS: { grip: FittedGrip; solid: (p: THREE.Vector3) => number }[] = [
  { grip: DISH_PINCH, solid: (p) => latheDistance(p, DISH_OUTLINE) },
  { grip: SCOOP_PINCH, solid: (p) => Math.min(capsule(p, v(0.005, 0, 0), v(0.085, 0, 0), 0.0021), p.length() - 0.0125) },
  {
    grip: TONGS_GRIP,
    solid: (p) => Math.min(...[-1, 1].flatMap((s) => [bar(p, v(0.027, 0, s * 0.006), 0.056, s * 0.22), bar(p, v(0.1, 0, -s * 0.0095), 0.1, s * 0.19), ring(p, v(0.158, 0, -s * 0.02))])),
  },
  { grip: ACID_POWER, solid: (p) => latheDistance(p, [[0, 0], [ACID_BOTTLE.r, 0], [ACID_BOTTLE.r, ACID_BOTTLE.h], [0.0165, ACID_BOTTLE.h], [0.0125, ACID_BOTTLE.h + 0.0125], [0.0014, ACID_BOTTLE.tip], [0, ACID_BOTTLE.tip]]) },
];
