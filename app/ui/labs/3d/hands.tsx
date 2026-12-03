"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { SafetyGoggles, indicatorBottleAt } from "./bench-props";
import type { SwirlMotion } from "./flow";
import { BURETTE, TILE_TOP } from "./geometry";
import { ACTION_TIMES, GRIPS, actionElapsed, actionShot, actionKeys, carrying, type HandAction, type HandActionKind, type Key } from "./hand-actions";
import type { Quality } from "./quality";
import { CarriedBottle, Dropper, Pipette } from "./setup-props";

// First-person hands: the MIT-licensed WebXR "generic-hand" models
// (public/labs/titration/hands, see CREDITS.md), posed by bending the finger
// joints, in nitrile gloves or bare, with a lab-coat cuff. They ride with
// the camera at the bottom corners, like a first-person game.
//
// The models' joints are all direct children of the armature, in hand space
// (as WebXR hand tracking drives them). Bending a joint rotates it, and
// every joint beyond it, about the joint's own x axis.

const FINGERS = {
  thumb: ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"],
  index: ["index-finger-metacarpal", "index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-phalanx-distal", "index-finger-tip"],
  middle: ["middle-finger-metacarpal", "middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-phalanx-distal", "middle-finger-tip"],
  ring: ["ring-finger-metacarpal", "ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-phalanx-distal", "ring-finger-tip"],
  pinky: ["pinky-finger-metacarpal", "pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-phalanx-distal", "pinky-finger-tip"],
} as const;
type Finger = keyof typeof FINGERS;

/**
 * Bend (radians, + = toward the palm) at each joint of each finger, from the
 * base; `thumbSwing` also turns the whole thumb at its base (a rotation
 * vector in hand space: axis × angle), to bring it across to face the fingers.
 */
type Pose = Record<Finger, number[]> & { thumbSwing?: [number, number, number] };
const RELAXED: Pose = {
  thumb: [0.1, 0.2, 0.25],
  index: [0, 0.32, 0.42, 0.25],
  middle: [0, 0.4, 0.5, 0.3],
  ring: [0, 0.48, 0.55, 0.32],
  pinky: [0, 0.56, 0.6, 0.34],
};

/**
 * Holding the flask by the neck, as people do: the middle of the index and
 * middle fingers round the neck (34 mm across: a loose curl, not a fist; the
 * palm and the web of the thumb stand off the glass), ring and little
 * fingers resting on the cone below it, the thumb swung across to the near
 * side (toward the student), pointing across the front of the flask (toward the fingers) close to
 * the glass with gentle bends (fitted so it follows the glass, not sticking
 * out from it). Fitted with the hand placement (DEFAULT_GRIP)
 * so no part of the glove passes through the glass or over the mouth, where
 * the titrant falls.
 */
const GRIP: Pose = {
  // Fitted by measuring the glove against the glass (nothing more than about
  // half a millimeter inside it, every finger touching): the hand sits well
  // back, so the neck rests against the middle of the fingers, not in the
  // web of the thumb, and the thumb lies along the near side almost straight
  // (no joint bent much, none bent backward), each finger in a natural curl.
  thumb: [0.42, 0.32, 0.34],
  thumbSwing: [1.75, 1.15, -0.5],
  index: [0, 0.84, 0.92, 0.5],
  middle: [0, 0.8, 0.88, 0.48],
  ring: [0, 0.66, 0.73, 0.4],
  pinky: [0, 0.43, 0.47, 0.26],
};

/** Thumb and index pinching the stopcock paddle, the other fingers tucked. */
const PINCH: Pose = {
  thumb: [0.45, 0.35, 0.3],
  index: [0, 0.7, 0.8, 0.4],
  middle: [0, 1.0, 1.1, 0.6],
  ring: [0, 1.15, 1.1, 0.6],
  pinky: [0, 1.25, 1.1, 0.55],
};

const lerpPose = (a: Pose, b: Pose, k: number): Pose => {
  const out = Object.fromEntries((Object.keys(FINGERS) as Finger[]).map((f) => [f, a[f].map((v, i) => v + ((b[f][i] ?? 0) - v) * k)])) as Pose;
  const sa = a.thumbSwing ?? [0, 0, 0];
  const sb = b.thumbSwing ?? [0, 0, 0];
  out.thumbSwing = [0, 1, 2].map((i) => sa[i] + (sb[i] - sa[i]) * k) as [number, number, number];
  return out;
};

/** Render layer for the hands (the main camera enables it). */
export const HANDS_LAYER = 1;

/** Sign that makes "+" bend toward the palm in these models. */
const FLEX_SIGN = -1;

function poseHand(root: THREE.Object3D, pose: Pose) {
  const bones = new Map<string, THREE.Object3D>();
  root.traverse((o) => bones.set(o.name, o));
  // Always pose from the model's rest pose (stored the first time).
  const rest = (root.userData.rest ??= Object.fromEntries(
    [...bones].map(([name, b]) => [name, { p: b.position.clone(), q: b.quaternion.clone() }]),
  )) as Record<string, { p: THREE.Vector3; q: THREE.Quaternion }>;
  bones.forEach((b, name) => {
    const r = rest[name];
    if (r) {
      b.position.copy(r.p);
      b.quaternion.copy(r.q);
    }
  });
  const axis = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  /** Turns a chain from joint i on: about `local` (the joint's own axis), or `space` (hand space). */
  const turnChain = (chain: THREE.Object3D[], i: number, local: THREE.Vector3, angle: number, space = false) => {
    const joint = chain[i];
    axis.copy(local);
    if (!space) axis.applyQuaternion(joint.quaternion);
    axis.normalize();
    turn.setFromAxisAngle(axis, angle);
    const pivot = joint.position.clone();
    for (let m = i; m < chain.length; m += 1) {
      const b = chain[m];
      if (m > i) b.position.sub(pivot).applyQuaternion(turn).add(pivot);
      b.quaternion.premultiply(turn);
    }
  };
  for (const finger of Object.keys(FINGERS) as Finger[]) {
    const chain = FINGERS[finger].map((n) => bones.get(n)).filter((b): b is THREE.Object3D => !!b);
    if (finger === "thumb" && pose.thumbSwing && chain.length) {
      const r = new THREE.Vector3(...pose.thumbSwing);
      if (r.lengthSq() > 1e-8) turnChain(chain, 0, r, r.length(), true);
    }
    pose[finger].forEach((angle, i) => {
      if (angle && i < chain.length - 1) turnChain(chain, i, new THREE.Vector3(1, 0, 0), FLEX_SIGN * angle);
    });
  }
}

/** Rotation taking the model's finger direction (−y) to `fingers` and the back of the hand (+x) to `back`. */
function aim(fingers: THREE.Vector3, back: THREE.Vector3): THREE.Quaternion {
  const y = fingers.clone().normalize().negate();
  const x = back.clone().sub(y.clone().multiplyScalar(back.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/**
 * The hand model closes off 22 mm past the wrist joint in a rim that the
 * forearm (FOREARM) can't quite cover in every pose, so it showed as a dark
 * seam. Past the wrist, the model is drawn in a little toward the wrist's
 * axis (more the further it goes), so that end always sits inside the
 * forearm. The geometry is shared by every copy of the model: done once.
 */
function tuckGloveEnd(root: THREE.Object3D) {
  const wrist = root.getObjectByName("wrist")?.position;
  if (!wrist) return;
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || mesh.geometry.userData.tucked) return;
    mesh.geometry.userData.tucked = true;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i += 1) {
      const past = pos.getY(i) - wrist.y;
      if (past <= 0.004) continue;
      const k = 1 - Math.min(1, (past - 0.004) / 0.018) * 0.22;
      pos.setX(i, wrist.x + (pos.getX(i) - wrist.x) * k);
      pos.setZ(i, wrist.z + (pos.getZ(i) - wrist.z) * k);
    }
    pos.needsUpdate = true;
  });
}

/** `curl` (read each frame, 0…1) blends the fingers from relaxed to `target`. */
function HandModel({ side, gloved, curl, target }: { side: "left" | "right"; gloved: boolean; curl?: () => number; target?: Pose }) {
  const { scene } = useGLTF(`/labs/titration/hands/${side}.glb`);
  const model = useMemo(() => {
    const m = cloneSkinned(scene);
    tuckGloveEnd(m);
    poseHand(m, RELAXED);
    return m;
  }, [scene]);
  const material = useMemo(
    () =>
      gloved
        ? new THREE.MeshPhysicalMaterial({ color: "#4f6ad0", roughness: 0.5, sheen: 0.7, sheenColor: new THREE.Color("#a8b8ff"), sheenRoughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4 })
        : new THREE.MeshPhysicalMaterial({ color: "#d8a487", roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color("#ffd2bf"), sheenRoughness: 0.6 }),
    [gloved],
  );
  useEffect(() => {
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if ((o as THREE.Mesh).isMesh) {
        // Drawn close to the camera at reduced scale, so a cast shadow would land in the wrong place.
        o.castShadow = false;
        o.receiveShadow = false;
      }
      if (mesh.isSkinnedMesh) {
        mesh.material = material;
        mesh.frustumCulled = false; // posed bones move it outside its rest bounds
      }
    });
  }, [model, material]);
  useEffect(() => () => material.dispose(), [material]);
  // Curl the fingers as the hand takes hold.
  const applied = useRef(0);
  useFrame(() => {
    if (!curl || !target) return;
    // Tuning hook (test scripts): a live grip pose for the right hand.
    const live = side === "right" ? (window as unknown as TuningHooks).__labGripPose : undefined;
    const k = Math.round(curl() * 50) / 50;
    if (k === applied.current && !live) return;
    applied.current = k;
    poseHand(model, lerpPose(RELAXED, live ?? target, k));
  });
  // Wrist joint in model space: the pivot for the cuff and the placement.
  const wrist = useMemo(() => model.getObjectByName("wrist")?.position.clone() ?? new THREE.Vector3(), [model]);
  // Hands live on their own layer: the main camera draws it, but the shadow
  // cameras don't, so the (close, scaled-down) hands never cast shadows.
  const root = useRef<THREE.Group>(null);
  useEffect(() => {
    root.current?.traverse((o) => o.layers.set(HANDS_LAYER));
  }, [model, gloved]);
  return (
    <group ref={root} position={wrist.clone().negate()}>
      <primitive object={model} />
      {/* Glove cuff and lab-coat sleeve, running back from the wrist (+y in the model) */}
      <group position={wrist}>
        {gloved && (
          // The glove runs on up the forearm into the sleeve: an oval like the
          // wrist's (wider across than through), widening a little toward the
          // elbow, so it reads as a glove over skin, not a cuff on a pipe.
          // Centered on the glove's wrist, which sits a little toward the thumb side (mirrored left and right).
          <mesh position={[side === "left" ? 0.0007 : -0.0007, 0, 0.001]} scale={[0.0187, 1, 0.0266]} geometry={FOREARM} material={material} />
        )}
        {/* The forearm's sleeve: solid at the wrist; with no upper arm to meet, it fades out well before its end */}
        <mesh position={[0.004, SLEEVE.y, 0]} material={SLEEVES[side]}>
          <cylinderGeometry args={[0.05, 0.04, SLEEVE.length, 28]} />
        </mesh>
      </group>
    </group>
  );
}

/** The forearm's sleeve, from just past the wrist toward the elbow (hand space: its center and length). */
const SLEEVE = { y: 0.205, length: 0.32 };
/**
 * How far each forearm's sleeve fades (0: solid, 1: faded), set each frame
 * by placeArm: faded when no upper arm is drawn (the bench view, where the
 * camera stands further back than an arm could reach, and the setup
 * close-ups), so the sleeve never shows an end.
 */
const SLEEVE_FADE = { left: { value: 0 }, right: { value: 0 } };
/** Hand-space distances past the wrist: solid up to FROM, then a smooth fade, gone by TO (well short of its end, 0.365). */
const FADE_FROM = 0.1;
const FADE_TO = 0.24;
function sleeveMaterial(fade: { value: number }) {
  // alphaTest: where it's faded away it's not drawn at all (no depth either).
  const m = new THREE.MeshStandardMaterial({ color: "#eef1f4", roughness: 0.85, transparent: true, alphaTest: 0.01 });
  const local = (y: number) => (y - SLEEVE.y).toFixed(4);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSleeveFade = fade;
    shader.vertexShader = "varying float vSleeveY;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvSleeveY = position.y;");
    shader.fragmentShader =
      "uniform float uSleeveFade;\nvarying float vSleeveY;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>\ndiffuseColor.a *= mix(1.0, 1.0 - smoothstep(${local(FADE_FROM)}, ${local(FADE_TO)}, vSleeveY), uSleeveFade);`,
      );
  };
  m.customProgramCacheKey = () => "lab-sleeve";
  return m;
}
const SLEEVES = { left: sleeveMaterial(SLEEVE_FADE.left), right: sleeveMaterial(SLEEVE_FADE.right) };

// Where the hands sit in front of the camera (camera space: x right, y up,
// −z forward). They're drawn small and close so they stay in front of
// nearby objects: a hand 0.3 m away drawn 0.13 m away at 0.44 scale looks
// the same.
const NEAR = 0.44;
/** The resting hands are drawn a bit smaller than life so they don't crowd the view. */
const REST_SIZE = 0.58;
type Placement = { wrist: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
const DEFAULT_PLACEMENT: Record<"left" | "right", Placement> = {
  right: { wrist: new THREE.Vector3(0.205, -0.125, -0.42), fingers: new THREE.Vector3(-0.32, 0.82, -0.46), back: new THREE.Vector3(0.35, 0.1, 0.93) },
  left: { wrist: new THREE.Vector3(-0.205, -0.125, -0.42), fingers: new THREE.Vector3(0.32, 0.82, -0.46), back: new THREE.Vector3(-0.35, 0.1, 0.93) },
};

/** Dev tuning: ?hand=wx,wy,wz,fx,fy,fz,bx,by,bz (right hand; the left mirrors it). */
function placement(): Record<"left" | "right", Placement> {
  if (typeof window === "undefined") return DEFAULT_PLACEMENT;
  const raw = new URLSearchParams(window.location.search).get("hand");
  const n = raw?.split(",").map(Number);
  if (!n || n.length !== 9 || n.some((v) => !Number.isFinite(v))) return DEFAULT_PLACEMENT;
  const v = (i: number, mirror = false) => new THREE.Vector3(mirror ? -n[i] : n[i], n[i + 1], n[i + 2]);
  return {
    right: { wrist: v(0), fingers: v(3), back: v(6) },
    left: { wrist: v(0, true), fingers: v(3, true), back: v(6, true) },
  };
}

/** A hand at work: wrist offset from a point, and finger and back directions (world). */
type TaskPlacement = { offset: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
/** Right hand on the flask neck (offset from the neck center). */
/**
 * Fitted with the hand square to the student, then turned about the flask's
 * axis (the neck and cone are round, so the fit holds) so the hand comes in
 * from the right and the arm stays out of the flask view.
 */
const GRIP_APPROACH = 0.65;
const turnToApproach = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), GRIP_APPROACH);
const DEFAULT_GRIP: TaskPlacement = {
  offset: turnToApproach(0.0666, -0.0172, 0.0842),
  fingers: turnToApproach(0.12, -0.18, -0.993),
  back: turnToApproach(0.993, 0, 0.12),
};
const NECK_Y = TILE_TOP + 0.128;
/**
 * Left hand pinching the stopcock paddle (offset from the plug's axis, closed).
 * The forearm slopes down and back toward the student's left shoulder (the
 * level grip turned about the pinch), so from the bench the arm doesn't run
 * flat across the view at eye height.
 */
const DEFAULT_STOPCOCK: TaskPlacement = {
  offset: new THREE.Vector3(-0.123, 0.002, 0.071),
  fingers: new THREE.Vector3(0.875, 0.345, -0.433),
  back: new THREE.Vector3(0.049, 0.315, 1.01),
};
/** The stopcock plug's axis runs along x through this point. */
const STOPCOCK_PIVOT = new THREE.Vector3(0, BURETTE.stopcockY, 0);

/**
 * Test-script hooks, like the camera's __labCam: a live grip placement and
 * pose (to fit the hand to the flask without reloading), and the right hand
 * and swirl motion, read back to measure the fit.
 */
type TuningHooks = {
  __labGrip?: { offset: number[]; fingers: number[]; back: number[] };
  __labGripPose?: Pose;
  __labHands?: { right: THREE.Object3D | null; motion: SwirlMotion };
};

/** Dev tuning: ?grip=… or ?stop=… as ox,oy,oz,fx,fy,fz,bx,by,bz. */
function taskPlacement(param: string, fallback: TaskPlacement): TaskPlacement {
  if (typeof window === "undefined") return fallback;
  const n = new URLSearchParams(window.location.search).get(param)?.split(",").map(Number);
  if (!n || n.length !== 9 || n.some((v) => !Number.isFinite(v))) return fallback;
  return { offset: new THREE.Vector3(n[0], n[1], n[2]), fingers: new THREE.Vector3(n[3], n[4], n[5]), back: new THREE.Vector3(n[6], n[7], n[8]) };
}

type StopcockHand = { hold: number; angle: number; last: number; movedAt: number };

/** The left hand holds the stopcock while it's being turned (and a moment after) or while it's open. */
function advanceStopcockHand(s: StopcockHand, open: number, now: number, dt: number) {
  if (Math.abs(open - s.last) > 1e-4) s.movedAt = now;
  s.last = open;
  const holding = open > 0.02 || now - s.movedAt < 1.2;
  s.hold += ((holding ? 1 : 0) - s.hold) * (1 - Math.exp(-dt * 4.5));
  s.angle += (open * (Math.PI / 2) - s.angle) * (1 - Math.exp(-dt * 10));
}

const smooth = (k: number) => k * k * (3 - 2 * k);

/** Shows the thing the hand is carrying now (none, without an action). */
function showCarried(carried: Record<HandActionKind, THREE.Group | null>, action: HandAction | null) {
  for (const kind of Object.keys(carried) as HandActionKind[]) {
    const g = carried[kind];
    if (g) g.visible = carrying(action, kind);
  }
}

const armTmp = { elbow: new THREE.Vector3(), shoulder: new THREE.Vector3(), forward: new THREE.Vector3() };
/** Runs an upper arm from the hand's elbow to the shoulder (side −1 left, 1 right), while the hand is out at full size. */
function placeArm(arm: { upper: THREE.Mesh | null; elbow: THREE.Mesh | null }, hand: THREE.Group | null, side: number, camera: THREE.Camera, offBody: boolean) {
  // No upper arm: the forearm's sleeve fades out instead of ending.
  const fade = SLEEVE_FADE[side > 0 ? "right" : "left"];
  fade.value = 1;
  if (!hand || !arm.upper || !arm.elbow) return;
  const s = hand.scale.x;
  const show = hand.visible && s > 0.6 && !offBody;
  arm.upper.visible = show;
  arm.elbow.visible = show;
  if (!show) return;
  const r = 0.05 * Math.min(1, (s - 0.6) / 0.3) * s;
  const elbow = armTmp.elbow.copy(ELBOW).multiplyScalar(s).applyQuaternion(hand.quaternion).add(hand.position);
  camera.getWorldDirection(armTmp.forward);
  const heading = Math.atan2(-armTmp.forward.x, -armTmp.forward.z);
  const dir = armTmp.shoulder.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z).applyAxisAngle(Y_AXIS, heading).add(camera.position).sub(elbow);
  const len = dir.length();
  if (len > ARM_REACH) {
    arm.upper.visible = false;
    arm.elbow.visible = false;
    return;
  }
  // The upper arm carries on from the elbow: the forearm's sleeve stays solid to meet it.
  fade.value = 0;
  arm.elbow.position.copy(elbow);
  arm.elbow.scale.setScalar(r * 1.02);
  arm.upper.position.copy(elbow).addScaledVector(dir, 0.5);
  arm.upper.quaternion.setFromUnitVectors(Y_AXIS, dir.normalize());
  arm.upper.scale.set(r, len, r);
}

/** A ref callback that keeps the object in `slots[key]`. */
function slot<T extends object, K extends keyof T>(slots: T, key: K) {
  return (value: T[K]) => {
    slots[key] = value;
  };
}
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/**
 * The gloved forearm, from inside the glove's wrist up into the sleeve
 * (model space, y toward the elbow; scaled to the wrist's oval). Its hand
 * end is closed, a rounded cap inside the wrist, so wherever the posed
 * glove and the forearm meet there's only the same blue surface, never an
 * open edge. It runs just outside the rim where the glove model closes off
 * (22 mm past the wrist joint), then widens gently toward the elbow.
 */
const FOREARM = new THREE.LatheGeometry(
  [
    [0, -0.014],
    [0.55, -0.01],
    [0.85, -0.004],
    [1.0, 0.003],
    // Over the rim where the glove model closes off (it would show as a dark line).
    [1.1, 0.01],
    [1.12, 0.024],
    [1.14, 0.04],
    [1.22, 0.07],
  ].map(([r, y]) => new THREE.Vector2(r, y)),
  40,
);
/** The elbow, in hand space: the far end of the forearm's sleeve. */
const ELBOW = new THREE.Vector3(0.004, 0.36, 0);
/**
 * The right shoulder, from the eye (meters): to the side, below and a little
 * behind, turned with the body (the camera's heading), not tipped with the
 * head, so looking down doesn't swing it into view. The left mirrors it.
 */
const SHOULDER = new THREE.Vector3(0.2, -0.32, 0.12);
/** Beyond this, the hand is reaching further than an arm can (seen from far back): no upper arm. */
const ARM_REACH = 0.85;
/** Lab-coat sleeve, for the upper arms. */
const sleeve = new THREE.MeshStandardMaterial({ color: "#eef1f4", roughness: 0.85 });

/**
 * The hands. At the bench, both rest at the bottom corners, following the
 * camera. In the close-up views they drop out of sight, unless an action
 * needs one, from any view: adjusting the stopcock brings the left hand to
 * its paddle (it stays while the stopcock is open, and turns with it), and
 * swirling brings the right hand to the flask neck, moving with the flask.
 */
export function FirstPersonHands({
  gloved,
  motion,
  stopcock,
  resting,
  action,
  quality,
}: {
  gloved: boolean;
  /** A bench action the right hand is doing (goggles, indicator, filling, pipetting), if any. */
  action: HandAction | null;
  quality: Quality;
  motion: SwirlMotion;
  stopcock: React.RefObject<number>;
  resting: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const t = useRef(0);
  const drop = useRef(0);
  // Left hand on the stopcock: 0 resting … 1 holding; the handle's eased angle.
  const stop = useMemo<StopcockHand>(() => ({ hold: 0, angle: 0, last: 0, movedAt: -10 }), []);
  const place = useMemo(() => placement(), []);
  const grip = useMemo(() => taskPlacement("grip", DEFAULT_GRIP), []);
  const pinch = useMemo(() => taskPlacement("stop", DEFAULT_STOPCOCK), []);
  // The left model is a mirror image: its back of the hand is −x, not +x.
  const rotations = useMemo(
    () => ({
      right: aim(place.right.fingers, place.right.back),
      left: aim(place.left.fingers, place.left.back.clone().negate()),
      grip: aim(grip.fingers, grip.back),
      pinch: aim(pinch.fingers, pinch.back.clone().negate()),
    }),
    [place, grip, pinch],
  );
  const tmp = useMemo(
    () => ({
      idlePos: new THREE.Vector3(),
      idleQuat: new THREE.Quaternion(),
      taskPos: new THREE.Vector3(),
      taskQuat: new THREE.Quaternion(),
      twist: new THREE.Quaternion(),
      tilt: new THREE.Quaternion(),
      tiltEuler: new THREE.Euler(),
      sway: new THREE.Vector3(),
    }),
    [],
  );
  // The right hand's bench actions: their keyframes and grips (computed once per action).
  const actionCurl = useRef(0);
  const keys = useMemo(() => (action ? actionKeys(action, indicatorBottleAt((action.indicator ?? "phenolphthalein") as IndicatorId)) : null), [action]);
  const grips = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(GRIPS) as HandActionKind[]).map((k) => {
          const hand = aim(GRIPS[k].hand.fingers, GRIPS[k].hand.back);
          return [k, { hand, inverse: hand.clone().invert(), offset: GRIPS[k].offset }];
        }),
      ) as Record<HandActionKind, { hand: THREE.Quaternion; inverse: THREE.Quaternion; offset: THREE.Vector3 }>,
    [],
  );
  // Scene objects moved every frame (filled in by ref callbacks).
  const carried = useMemo<Record<HandActionKind, THREE.Group | null>>(() => ({ goggles: null, indicator: null, naoh: null, hcl: null }), []);
  const pipetteFill = useRef(0);
  const arms = useMemo<Record<"left" | "right", { upper: THREE.Mesh | null; elbow: THREE.Mesh | null }>>(
    () => ({ left: { upper: null, elbow: null }, right: { upper: null, elbow: null } }),
    [],
  );
  const rightCurl = useMemo(() => () => Math.max(motion.grip, actionCurl.current), [motion]);
  useEffect(() => {
    (window as unknown as TuningHooks).__labHands = { right: right.current, motion };
  }, [motion]);
  const leftCurl = useMemo(() => () => stop.hold, [stop]);

  useFrame((_, dt) => {
    t.current += dt;
    const step = Math.min(dt, 0.05);
    // Lowered out of view in the close-up views.
    drop.current += ((resting ? 0 : 1) - drop.current) * (1 - Math.exp(-step * 6));
    const hidden = drop.current > 0.98;
    // A slight idle sway, like breathing, plus the lowering (camera space).
    tmp.sway.set(0, Math.sin(t.current * 1.3) * 0.0012 - drop.current * 0.09, 0).applyQuaternion(camera.quaternion);
    const restScale = NEAR * REST_SIZE;

    // Left: to the stopcock while it's being turned or is open.
    advanceStopcockHand(stop, stopcock.current ?? 0, t.current, step);
    if (left.current) {
      tmp.idlePos.copy(place.left.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.left);
      // The hand turns with the paddle, about the plug's axis (a little less, as a wrist would).
      tmp.twist.setFromAxisAngle(X_AXIS, -stop.angle * 0.8);
      tmp.taskPos.copy(pinch.offset).applyQuaternion(tmp.twist).add(STOPCOCK_PIVOT);
      tmp.taskQuat.copy(tmp.twist).multiply(rotations.pinch);
      const k = smooth(stop.hold);
      left.current.position.lerpVectors(tmp.idlePos, tmp.taskPos, k);
      left.current.quaternion.slerpQuaternions(tmp.idleQuat, tmp.taskQuat, k);
      left.current.scale.setScalar(restScale + (1 - restScale) * k);
      left.current.visible = !hidden || stop.hold > 0.01;
    }

    // Right: to the flask neck while swirling, moving (and tipping) with the flask.
    // A bench action (goggles, indicator, filling, pipetting) takes it over.
    const acting = action && keys ? actionElapsed(action) : -1;
    if (right.current && action && keys && acting >= 0 && acting < ACTION_TIMES[action.kind].end) {
      tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
      const grip = grips[action.kind];
      const wristOf = (key: Key, out: { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number }) => {
        if (key.pose === "idle") {
          out.pos.copy(tmp.idlePos);
          out.quat.copy(tmp.idleQuat);
          out.scale = restScale;
          return;
        }
        const { p, q, space } = key.pose;
        const cam = space === "camera";
        out.scale = cam ? NEAR : 1;
        const propPos = cam ? p.clone().multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position) : p;
        const propQuat = cam ? camera.quaternion.clone().multiply(q) : q;
        // The hand turns with the thing it holds; the wrist is where the grip puts it.
        out.quat.copy(propQuat).multiply(grip.hand);
        out.pos.copy(grip.offset).multiplyScalar(out.scale).applyQuaternion(out.quat).negate().add(propPos);
      };
      let i = 0;
      while (i < keys.length - 2 && acting >= keys[i + 1].t) i += 1;
      const a = keys[i];
      const b = keys[i + 1];
      const k = smooth(Math.max(0, Math.min(1, (acting - a.t) / (b.t - a.t))));
      const pa = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };
      const pb = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };
      wristOf(a, pa);
      wristOf(b, pb);
      right.current.position.lerpVectors(pa.pos, pb.pos, k);
      right.current.quaternion.slerpQuaternions(pa.quat, pb.quat, k);
      right.current.scale.setScalar(pa.scale + (pb.scale - pa.scale) * k);
      right.current.visible = true;
      actionCurl.current = a.curl + (b.curl - a.curl) * k;
      // The pipette fills to the mark in the acid, and runs out into the flask.
      pipetteFill.current = action.kind === "hcl" ? (acting < 2.9 ? smooth(Math.max(0, Math.min(1, (acting - 0.75) / 0.7))) : 1 - smooth(Math.max(0, Math.min(1, (acting - 2.95) / 0.8)))) : 0;
      showCarried(carried, action);
    } else if (right.current) {
      actionCurl.current = 0;
      showCarried(carried, null);
      tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
      const live = (window as unknown as TuningHooks).__labGrip;
      const offset = live ? new THREE.Vector3(...live.offset) : grip.offset;
      const gripRotation = live ? aim(new THREE.Vector3(...live.fingers), new THREE.Vector3(...live.back)) : rotations.grip;
      // The flask's tilt as it circles (as Flask sets it), about its base.
      tmp.tilt.setFromEuler(tmp.tiltEuler.set(motion.z * 3, 0, -motion.x * 3));
      tmp.taskPos.set(0, NECK_Y - TILE_TOP, 0).add(offset).applyQuaternion(tmp.tilt).add(new THREE.Vector3(motion.x, TILE_TOP, motion.z));
      tmp.taskQuat.copy(tmp.tilt).multiply(gripRotation);
      const k = smooth(motion.grip);
      right.current.position.lerpVectors(tmp.idlePos, tmp.taskPos, k);
      right.current.quaternion.slerpQuaternions(tmp.idleQuat, tmp.taskQuat, k);
      right.current.scale.setScalar(restScale + (1 - restScale) * k);
      right.current.visible = !hidden || motion.grip > 0.01;
    }

    // Upper arms: from the elbow (the end of the forearm sleeve) back to the
    // shoulder, beside and below the eye, whenever a hand is out at work.
    // In an action's close-up the camera stands off to the side, where the
    // student's own shoulder would be, so the upper arm would fill the shot.
    // Putting on goggles, the elbow comes up close in front of the chest: no upper arm then either.
    const offBody = actionShot(action) !== null || action?.kind === "goggles";
    placeArm(arms.left, left.current, -1, camera, offBody);
    placeArm(arms.right, right.current, 1, camera, offBody);
  });

  const carry = (kind: HandActionKind) => ({
    ref: slot(carried, kind),
    position: GRIPS[kind].offset,
    quaternion: grips[kind].inverse,
    visible: false,
  });
  const arm = (side: "left" | "right") => (
    <group key={side}>
      <mesh ref={slot(arms[side], "upper")} material={sleeve} visible={false} layers={HANDS_LAYER}>
        <cylinderGeometry args={[1, 1.1, 1, 24, 1, true]} />
      </mesh>
      <mesh ref={slot(arms[side], "elbow")} material={sleeve} visible={false} layers={HANDS_LAYER}>
        <sphereGeometry args={[1, 20, 14]} />
      </mesh>
    </group>
  );
  return (
    <>
      <group ref={left}>
        <HandModel side="left" gloved={gloved} curl={leftCurl} target={PINCH} />
      </group>
      <group ref={right}>
        <HandModel side="right" gloved={gloved} curl={rightCurl} target={GRIP} />
        {/* What the right hand carries in a bench action. */}
        <group {...carry("goggles")}>
          <SafetyGoggles x={0} z={0} />
        </group>
        <group {...carry("indicator")}>
          <Dropper />
        </group>
        <group {...carry("naoh")}>
          <CarriedBottle quality={quality} />
        </group>
        <group {...carry("hcl")}>
          <Pipette fill={pipetteFill} />
        </group>
      </group>
      {arm("left")}
      {arm("right")}
    </>
  );
}

useGLTF.preload("/labs/titration/hands/right.glb");
useGLTF.preload("/labs/titration/hands/left.glb");
