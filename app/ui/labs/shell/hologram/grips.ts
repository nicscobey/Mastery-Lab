import * as THREE from "three";
import { latheDistance } from "../hands/fit";
import { ALL_ROUND, type FittedGrip, type GripFamily } from "../hands/grips";
import type { Pose } from "../hands/hand-pose";

// How the hand holds what's carried at the hologram table
// (docs/labs/lab-framework.md §9), the same in every lab: a ball of any size,
// a scoop, a strip of metal, a bottle, a beaker, a small device. Fitted by
// measuring: lib/labs/shell/test/hologram-grips.test.ts. No React.

/** A thing's grip, and where the thing stands from the point the pointer carries. */
export type HeldBy = { grip: FittedGrip; at: THREE.Vector3 };
export const heldBy = (grip: FittedGrip, y = 0, x = 0): HeldBy => ({ grip, at: new THREE.Vector3(x, y, 0) });

type Three = [number, number, number];
type Finger = [knuckle: number, middle: number, tip?: number];
const v = (a: Three) => new THREE.Vector3(...a);
const bend = ([a, b, c = b * 0.6]: Finger) => [0, a, b, c];
function grip(tool: string, family: GripFamily, hand: { fingers: Three; back: Three; offset: Three }, joints: { thumb: Three; swing: Three; index: Finger; middle: Finger; ring: Finger; pinky: Finger }, turn?: FittedGrip["turn"]): FittedGrip {
  const pose: Pose = { thumb: joints.thumb, thumbSwing: joints.swing, index: bend(joints.index), middle: bend(joints.middle), ring: bend(joints.ring), pinky: bend(joints.pinky) };
  return { tool, family, side: "right", pose, holdCurl: 1, turn, place: { kind: "held", hand: { fingers: v(hand.fingers), back: v(hand.back) }, offset: v(hand.offset) } };
}

/** Balls, by radius: held from the right, so most of each still shows. The nearest size is close enough for a piece of light. */
export const BALLS: { r: number; grip: FittedGrip }[] = [
  {
    r: 0.0135,
    grip: grip("small-ball", "pinch", { fingers: [-0.3469, 0.45, -0.8229], back: [0.0129, 0.8796, 0.4756], offset: [-0.0642, -0.1183, -0.0352] }, { thumb: [0.713, 0.475, 0.467], swing: [1.052, 0.978, -0.429], index: [0.547, 0.784, 0.155], middle: [0.547, 0.761], ring: [0.547, 1.028], pinky: [0.547, 0.618] }),
  },
  {
    r: 0.022,
    grip: grip("ball", "pinch", { fingers: [-0.3569, 0.5392, -0.7628], back: [0.5758, 0.77, 0.2748], offset: [-0.071, -0.1251, -0.0281] }, { thumb: [0.382, 0.621, 0.606], swing: [0.615, 0.58, -0.256], index: [0.379, 0.574, 0.098], middle: [0.307, 1.127], ring: [0.307, 0.984], pinky: [0.307, 0.819] }),
  },
  {
    r: 0.034,
    grip: grip("large-ball", "pinch", { fingers: [-0.3714, 0.4115, -0.8323], back: [0.2685, 0.9057, 0.328], offset: [-0.07, -0.1225, -0.0402] }, { thumb: [0.83, 0.155, 0.86], swing: [1.127, 0.773, -0.631], index: [0.228, 0.729, 0.096], middle: [0.368, 1.031], ring: [0.368, 1.201], pinky: [0.368, 1.058] }),
  },
];
/** The grip for a ball this big. */
export const ballGrip = (r: number) => BALLS.reduce((best, b) => (Math.abs(b.r - r) < Math.abs(best.r - r) ? b : best)).grip;

const ROUND = { fingers: [-0.35, 0, -0.94] as Three, back: [0.94, 0, -0.35] as Three };
/** A beaker (or an ice bucket), round its middle. */
export const BEAKER_HOLD = grip("small-beaker", "power", { ...ROUND, offset: [-0.064, -0.083, 0.036] }, { thumb: [0.305, 0.448, 0.39], swing: [2.004, 1.61, -0.585], index: [0.496, 1.022], middle: [0.384, 1.217], ring: [0.528, 0.815], pinky: [0.238, 0.758] }, ALL_ROUND);
/** A dropper bottle, round its body. */
export const BOTTLE_HOLD = grip("small-bottle", "power", { ...ROUND, offset: [-0.056, -0.083, 0.028] }, { thumb: [0.539, 0.95, -0.007], swing: [1.071, 0.895, -1.101], index: [0.742, 1.007], middle: [0.77, 1.022], ring: [0.644, 0.947], pinky: [0.384, 0.807] }, ALL_ROUND);
/** A gas canister. */
export const CAN_HOLD = grip("canister", "power", { ...ROUND, offset: [-0.047, -0.083, 0.03] }, { thumb: [0.597, 1.296, 0.498], swing: [0.464, 0.547, -1.123], index: [0.869, 1.191], middle: [0.747, 1.277], ring: [0.763, 1.116], pinky: [0.376, 1.027] }, ALL_ROUND);
/** A strip of metal standing up, by its top. */
export const STRIP_HOLD = grip("strip", "pinch", { fingers: [-0.5356, -0.3059, -0.7871], back: [-0.151, 0.9518, -0.2671], offset: [-0.1248, -0.1375, -0.026] }, { thumb: [0.769, 0.446, 0.68], swing: [0.86, 0.837, -0.347], index: [0.435, 1.086, 0.905], middle: [0.435, 1.353], ring: [0.436, 1.086], pinky: [0.436, 0.936] });
/** A small device on a flat base (a hot plate, a scale), by its right side. */
export const BASE_HOLD = grip("small-base", "pinch", { fingers: [-0.6256, 0.3498, -0.6973], back: [0.3334, 0.928, 0.1664], offset: [-0.0761, -0.1443, -0.0451] }, { thumb: [0.624, 0.553, 0.275], swing: [0.84, 1.339, -0.017], index: [0.679, 1.135, 0.147], middle: [0.356, 0.998], ring: [0.363, 0.725], pinky: [0.365, 0.566] });
/** A scoop with its handle to the right, by the handle. */
export const SCOOP_HOLD = grip("scoop-handle", "pinch", { fingers: [-0.5693, -0.2139, -0.7938], back: [0.1077, 0.9379, -0.3299], offset: [-0.0743, -0.1569, -0.0706] }, { thumb: [0.643, 0.356, 0.611], swing: [0.764, 1.046, -0.252], index: [0.381, 1.207, 0.889], middle: [0.381, 1.611], ring: [0.381, 1.071], pinky: [0.381, 0.929] });

// ---------------------------------------------------------------- the shapes

const box = (p: THREE.Vector3, at: Three, size: Three, yaw = 0) => {
  const q = p.clone().sub(v(at)).applyEuler(new THREE.Euler(0, -yaw, 0));
  const d = [Math.abs(q.x) - size[0] / 2, Math.abs(q.y) - size[1] / 2, Math.abs(q.z) - size[2] / 2];
  return Math.hypot(...d.map((x) => Math.max(x, 0))) + Math.min(0, Math.max(...d));
};
/** An upright cylinder, as tall as the hand, so all four fingers have something to be measured against. */
const round = (r: number) => (p: THREE.Vector3) => Math.hypot(p.x, p.z) - r;

/** Every grip, and how far a point is from what it holds (its own space; negative inside). */
export const HOLOGRAM_GRIPS: { grip: FittedGrip; solid: (p: THREE.Vector3) => number }[] = [
  ...BALLS.map(({ r, grip }) => ({ grip, solid: (p: THREE.Vector3) => p.length() - r })),
  { grip: BEAKER_HOLD, solid: round(0.0305) },
  { grip: BOTTLE_HOLD, solid: round(0.0215) },
  { grip: CAN_HOLD, solid: round(0.017) },
  { grip: STRIP_HOLD, solid: (p) => box(p, [0, 0.048, 0], [0.024, 0.08, 0.002], 0.45) },
  { grip: BASE_HOLD, solid: (p) => Math.min(box(p, [0, 0.0105, 0], [0.072, 0.021, 0.056]), latheDistance(p, [[0, 0], [0.026, 0], [0.026, 0.027], [0, 0.027]])) },
  { grip: SCOOP_HOLD, solid: (p) => Math.min(new THREE.Line3(v([0.0157, 0, 0]), v([0.0843, 0.0139, 0])).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p) - 0.0028, p.length() - 0.017) },
];
