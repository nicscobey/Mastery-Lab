import * as THREE from "three";
import { BURETTE, FLASK_OUTER, FLASK_RIM_Y, TILE_TOP } from "../../titration/geometry";
import { aim, lerpPose, poseHand, RELAXED, type Pose } from "./hand-pose";

// Measuring the right hand against the dropper and what's around it, for
// fitting the dropper grip and for the unit test that checks it
// (lib/labs/titration/test/dropper-grip.test.ts). Plain math, no React.

/** The dropper's outline (radius, height above its tip), as setup-props.tsx draws it: tube, collar, bulb. */
export const DROPPER_PARTS: Record<"tube" | "collar" | "bulb", [number, number][]> = {
  tube: [
    [0, 0],
    [0.0012, 0],
    [0.0028, 0.06],
    [0, 0.06],
  ],
  collar: [
    [0, 0.059],
    [0.0078, 0.059],
    [0.0078, 0.069],
    [0, 0.069],
  ],
  bulb: Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * Math.PI;
    return [Math.sin(a) * 0.0062, 0.078 - Math.cos(a) * 0.012] as [number, number];
  }),
};

/** Signed distance from a point to a closed 2D polygon (negative inside). */
export function polygonDistance(px: number, py: number, poly: [number, number][]): number {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const ex = bx - ax;
    const ey = by - ay;
    const len = ex * ex + ey * ey;
    const t = len > 0 ? Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / len)) : 0;
    d = Math.min(d, Math.hypot(px - ax - ex * t, py - ay - ey * t));
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

/**
 * Signed distance to a solid of revolution about y, given its outline
 * (radius, y; its ends on the axis). The outline is mirrored across the axis
 * first, so the axis itself isn't taken for an edge.
 */
export function latheDistance(p: THREE.Vector3, outline: [number, number][]) {
  const full = [...outline, ...outline.slice().reverse().map(([r, y]) => [-r, y] as [number, number])];
  return polygonDistance(Math.hypot(p.x, p.z), p.y, full);
}

/** Signed distance from a point (dropper space: origin at the tip, y up) to each part of the dropper. */
export function dropperDistance(p: THREE.Vector3) {
  return {
    tube: latheDistance(p, DROPPER_PARTS.tube),
    collar: latheDistance(p, DROPPER_PARTS.collar),
    bulb: latheDistance(p, DROPPER_PARTS.bulb),
  };
}

/** The glove's vertices, by finger, posed: hand space (the wrist at the origin, as the hands group places it). */
export type HandMesh = { model: THREE.Object3D; mesh: THREE.SkinnedMesh; wrist: THREE.Vector3; finger: string[] };

export function handMesh(model: THREE.Object3D): HandMesh {
  let mesh: THREE.SkinnedMesh | null = null;
  model.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  if (!mesh) throw new Error("No skinned mesh in the hand model.");
  const m = mesh as THREE.SkinnedMesh;
  const wrist = model.getObjectByName("wrist")?.position.clone() ?? new THREE.Vector3();
  const index = m.geometry.getAttribute("skinIndex");
  const weight = m.geometry.getAttribute("skinWeight");
  const names = m.skeleton.bones.map((b) => b.name);
  const finger: string[] = [];
  for (let i = 0; i < index.count; i += 1) {
    let best = 0;
    for (let k = 1; k < 4; k += 1) if (weight.getComponent(i, k) > weight.getComponent(i, best)) best = k;
    finger.push(names[index.getComponent(i, best)]);
  }
  return { model, mesh: m, wrist, finger };
}

/** Poses the hand (curl 0…1 from relaxed to `target`) and returns every vertex in hand space. */
export function posedVertices(h: HandMesh, target: Pose, curl: number): THREE.Vector3[] {
  poseHand(h.model, lerpPose(RELAXED, target, curl));
  h.model.updateMatrixWorld(true);
  h.mesh.skeleton.update();
  const out: THREE.Vector3[] = [];
  const count = h.mesh.geometry.getAttribute("position").count;
  for (let i = 0; i < count; i += 1) {
    const v = new THREE.Vector3();
    h.mesh.getVertexPosition(i, v);
    out.push(v.applyMatrix4(h.mesh.matrixWorld).sub(h.wrist));
  }
  return out;
}

/** A grip: the hand's finger and back directions in the held thing's space, and the wrist's offset (hand space). */
export type GripSpec = { hand: { fingers: THREE.Vector3; back: THREE.Vector3 }; offset: THREE.Vector3 };

/** Hand-space vertices into the held thing's space (as hands.tsx places the hand around it). */
export function toHeld(vertices: THREE.Vector3[], grip: GripSpec): THREE.Vector3[] {
  const hand = aim(grip.hand.fingers, grip.hand.back);
  return vertices.map((v) => v.clone().sub(grip.offset).applyQuaternion(hand));
}

/** Is this vertex on a finger pad that holds the bulb (thumb or index, last segment)? */
export const isPad = (bone: string, finger: "thumb" | "index") =>
  finger === "thumb" ? bone === "thumb-phalanx-distal" || bone === "thumb-tip" : bone === "index-finger-phalanx-distal" || bone === "index-finger-tip";

// ---------------------------------------------------------------- the bench around it

/** The burette from its tip up (radius, y above the bench), as burette.tsx draws it. */
const BURETTE_OUTLINE: [number, number][] = [
  [0, BURETTE.tipY],
  [0.0036, BURETTE.tipY],
  [0.0042, BURETTE.stemBottom],
  [0.0042, BURETTE.taperBottom],
  [BURETTE.rOuter, BURETTE.tubeBottom],
  [BURETTE.rOuter, 1],
  [0, 1],
];
/** The flask, standing on the tile (solid: the hand stays out of its mouth too). */
const FLASK_SOLID: [number, number][] = [...FLASK_OUTER.map(([r, y]) => [r, y + TILE_TOP] as [number, number]), [0, FLASK_RIM_Y + TILE_TOP]];
/** An indicator bottle's glass (bench-props.tsx, DropperBottle), standing 4 mm up on the rack. */
const BOTTLE_OUTLINE: [number, number][] = [
  [0, 0.004],
  [0.0136, 0.004],
  [0.0136, 0.048],
  [0.012, 0.054],
  [0.0068, 0.058],
  [0.0062, 0.062],
  [0, 0.062],
];

/** Signed distance to an axis-aligned box. */
function boxDistance(p: THREE.Vector3, min: [number, number, number], max: [number, number, number]) {
  const q = [Math.max(min[0] - p.x, p.x - max[0]), Math.max(min[1] - p.y, p.y - max[1]), Math.max(min[2] - p.z, p.z - max[2])];
  const outside = Math.hypot(...q.map((v) => Math.max(v, 0)));
  return outside > 0 ? outside : Math.max(...q);
}

/**
 * Signed distance from a point (world) to what the hand works among while
 * adding indicator: the bench top, the flask, the burette, its stopcock
 * (barrel, nut and the paddle, closed or open) and the indicator bottles.
 */
export function benchDistance(p: THREE.Vector3, bottles: THREE.Vector3[]) {
  const y = BURETTE.stopcockY;
  let d = Math.min(
    p.y,
    latheDistance(p, FLASK_SOLID),
    latheDistance(p, BURETTE_OUTLINE),
    boxDistance(p, [-0.027, y - 0.0085, -0.0085], [0.028, y + 0.0085, 0.0085]),
    boxDistance(p, [-0.027, y - 0.019, -0.019], [-0.016, y + 0.019, 0.019]),
  );
  for (const b of bottles) d = Math.min(d, latheDistance(p.clone().sub(b), BOTTLE_OUTLINE));
  return d;
}
