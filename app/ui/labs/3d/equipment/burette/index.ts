import * as THREE from "three";
import type { ControlSpec } from "@/lib/labs/core/controls";
import { BURETTE, BURETTE_TOP } from "../../geometry";
import { PINCH } from "../../hand-pose";
import { latheDistance } from "../../hands/fit";
import type { FittedGrip } from "../../hands/grips";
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
    offset: new THREE.Vector3(-0.123, 0.002, 0.071),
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
/** Signed distance to an axis-aligned box. */
function box(p: THREE.Vector3, min: [number, number, number], max: [number, number, number]) {
  const q = [Math.max(min[0] - p.x, p.x - max[0]), Math.max(min[1] - p.y, p.y - max[1]), Math.max(min[2] - p.z, p.z - max[2])];
  const outside = Math.hypot(...q.map((v) => Math.max(v, 0)));
  return outside > 0 ? outside : Math.max(...q);
}
/** The stopcock's barrel and its paddle (closed), as model.tsx draws them. */
export function stopcockDistance(p: THREE.Vector3) {
  const y = BURETTE.stopcockY;
  return Math.min(box(p, [-0.027, y - 0.0085, -0.0085], [0.028, y + 0.0085, 0.0085]), box(p, [-0.027, y - 0.019, -0.019], [-0.016, y + 0.019, 0.019]));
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
