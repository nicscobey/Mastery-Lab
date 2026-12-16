import * as THREE from "three";
import type { ControlSpec } from "@/lib/labs/core/controls";
import { BURETTE, BURETTE_TOP } from "../../titration/geometry";
import { PINCH } from "../../shell/hands/hand-pose";
import { latheDistance } from "../../shell/hands/fit";
import type { FittedGrip } from "../../titration/grips";
import type { Equipment } from "../types";

// The 50 mL burette on its stand (model.tsx). Its space is the bench's: it
// stands on x = z = 0.

/**
 * `burette.pinch`: the left hand pinching the stopcock paddle (the wrist
 * from the plug's axis, closed). The forearm slopes down and back toward
 * the student's left shoulder (the level grip turned about the pinch), so
 * from the bench the arm doesn't run flat across the view at eye height.
 */
export const STOPCOCK_PINCH: FittedGrip = {
  tool: "burette",
  family: "pinch",
  side: "left",
  pose: PINCH,
  holdCurl: 1,
  place: {
    kind: "on",
    anchor: new THREE.Vector3(0, BURETTE.stopcockY, 0),
    offset: new THREE.Vector3(-0.11591, 0.00674, 0.07314),
    fingers: new THREE.Vector3(0.875, 0.345, -0.433),
    back: new THREE.Vector3(0.049, 0.315, 1.01),
  },
};

/** The stopcock: 0 closed … 1 fully open, the left hand on it. */
export const STOPCOCK: ControlSpec = {
  id: "stopcock",
  name: "Stopcock",
  hand: "left",
  kind: { range: [0, 1], step: 0.05 },
  keys: [
    { key: "[ and ]", does: "Close or open the stopcock a little" },
    { key: "\\", does: "Close the stopcock" },
  ],
};

/** The burette from its tip up (radius, y above the bench), as model.tsx draws it. */
const OUTLINE: [number, number][] = [
  [0, BURETTE.tipY],
  [0.0036, BURETTE.tipY],
  [0.0042, BURETTE.stemBottom],
  [0.0042, BURETTE.taperBottom],
  [BURETTE.rOuter, BURETTE.tubeBottom],
  [BURETTE.rOuter, 1],
  [0, 1],
];
/** Signed distance to a cylinder along x (radius r, from x0 to x1) through (·, y, 0). */
function rodX(p: THREE.Vector3, y: number, r: number, x0: number, x1: number) {
  const radial = Math.hypot(p.y - y, p.z) - r;
  const along = Math.abs(p.x - (x0 + x1) / 2) - (x1 - x0) / 2;
  const outside = Math.hypot(Math.max(radial, 0), Math.max(along, 0));
  return outside > 0 ? outside : Math.max(radial, along);
}
/** Signed distance to a box with rounded edges (center c, half sizes h, edge radius r). */
function roundedBox(p: THREE.Vector3, c: [number, number, number], h: [number, number, number], r: number) {
  const q = [Math.abs(p.x - c[0]) - h[0] + r, Math.abs(p.y - c[1]) - h[1] + r, Math.abs(p.z - c[2]) - h[2] + r];
  return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - r;
}
/**
 * The stopcock, closed, as model.tsx draws it (turned 180°, so the paddle
 * is on the left, −x): the glass barrel, the PTFE plug through it, the hub
 * and the flat paddle across the tube, and the nut on the right.
 */
export function stopcockDistance(p: THREE.Vector3) {
  const y = BURETTE.stopcockY;
  return Math.min(
    rodX(p, y, 0.0078, -0.0155, 0.0155),
    rodX(p, y, 0.0054, -0.017, 0.019),
    rodX(p, y, 0.0056, -0.021, -0.016),
    roundedBox(p, [-0.022, y, 0], [0.0021, 0.00375, 0.017], 0.0018),
    rodX(p, y, 0.0062, 0.0185, 0.026),
  );
}

export const BURETTE_EQUIPMENT: Equipment = {
  id: "burette",
  name: "Burette",
  grips: [STOPCOCK_PINCH],
  ports: { tip: new THREE.Vector3(0, BURETTE.tipY, 0), top: new THREE.Vector3(0, BURETTE_TOP, 0) },
  controls: [STOPCOCK],
  verbs: ["read", "pour"],
  solid: (p) => Math.min(latheDistance(p, OUTLINE), stopcockDistance(p)),
  keyboard: "Burette: read the volume",
};
