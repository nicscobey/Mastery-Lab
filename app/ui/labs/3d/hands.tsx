"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { SwirlMotion } from "./flow";
import { BURETTE, TILE_TOP } from "./geometry";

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

/** Bend (radians, + = toward the palm) at each joint of each finger, from the base. */
type Pose = Record<Finger, number[]>;
const RELAXED: Pose = {
  thumb: [0.1, 0.2, 0.25],
  index: [0, 0.32, 0.42, 0.25],
  middle: [0, 0.4, 0.5, 0.3],
  ring: [0, 0.48, 0.55, 0.32],
  pinky: [0, 0.56, 0.6, 0.34],
};

/** Fingers wrapped round a flask neck. */
const GRIP: Pose = {
  thumb: [0.35, 0.45, 0.35],
  index: [0, 1.25, 1.3, 0.75],
  middle: [0, 1.3, 1.35, 0.75],
  ring: [0, 1.35, 1.35, 0.75],
  pinky: [0, 1.4, 1.3, 0.7],
};

/** Thumb and index pinching the stopcock paddle, the other fingers tucked. */
const PINCH: Pose = {
  thumb: [0.45, 0.35, 0.3],
  index: [0, 0.7, 0.8, 0.4],
  middle: [0, 1.0, 1.1, 0.6],
  ring: [0, 1.15, 1.1, 0.6],
  pinky: [0, 1.25, 1.1, 0.55],
};

const lerpPose = (a: Pose, b: Pose, k: number): Pose =>
  Object.fromEntries((Object.keys(a) as Finger[]).map((f) => [f, a[f].map((v, i) => v + ((b[f][i] ?? 0) - v) * k)])) as Pose;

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
  for (const finger of Object.keys(FINGERS) as Finger[]) {
    const chain = FINGERS[finger].map((n) => bones.get(n)).filter((b): b is THREE.Object3D => !!b);
    pose[finger].forEach((angle, i) => {
      if (!angle || i >= chain.length - 1) return;
      const joint = chain[i];
      axis.set(1, 0, 0).applyQuaternion(joint.quaternion).normalize();
      turn.setFromAxisAngle(axis, FLEX_SIGN * angle);
      const pivot = joint.position.clone();
      for (let m = i; m < chain.length; m += 1) {
        const b = chain[m];
        if (m > i) b.position.sub(pivot).applyQuaternion(turn).add(pivot);
        b.quaternion.premultiply(turn);
      }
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

/** `curl` (read each frame, 0…1) blends the fingers from relaxed to `target`. */
function HandModel({ side, gloved, curl, target }: { side: "left" | "right"; gloved: boolean; curl?: () => number; target?: Pose }) {
  const { scene } = useGLTF(`/labs/titration/hands/${side}.glb`);
  const model = useMemo(() => {
    const m = cloneSkinned(scene);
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
    const k = Math.round(curl() * 50) / 50;
    if (k === applied.current) return;
    applied.current = k;
    poseHand(model, lerpPose(RELAXED, target, k));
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
          <mesh position={[0, 0.03, 0]} material={material}>
            <cylinderGeometry args={[0.034, 0.03, 0.05, 28]} />
          </mesh>
        )}
        {/* Long enough that its end stays out of view, even when the hand reaches for the flask */}
        <mesh position={[0.004, 0.205, 0]}>
          <cylinderGeometry args={[0.05, 0.04, 0.32, 28]} />
          <meshStandardMaterial color="#eef1f4" roughness={0.85} />
        </mesh>
      </group>
    </group>
  );
}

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
const DEFAULT_GRIP: TaskPlacement = {
  offset: new THREE.Vector3(0.035, -0.02, 0.08),
  fingers: new THREE.Vector3(-0.15, 0.05, -0.99),
  back: new THREE.Vector3(1, 0, 0.15),
};
const NECK_Y = TILE_TOP + 0.128;
/** Left hand pinching the stopcock paddle (offset from the plug's axis, closed). */
const DEFAULT_STOPCOCK: TaskPlacement = {
  offset: new THREE.Vector3(-0.121, 0.049, 0.05),
  fingers: new THREE.Vector3(1, -0.1, -0.25),
  back: new THREE.Vector3(0, 0.35, 1),
};
/** The stopcock plug's axis runs along x through this point. */
const STOPCOCK_PIVOT = new THREE.Vector3(0, BURETTE.stopcockY, 0);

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
const X_AXIS = new THREE.Vector3(1, 0, 0);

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
}: {
  gloved: boolean;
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
      sway: new THREE.Vector3(),
    }),
    [],
  );
  const rightCurl = useMemo(() => () => motion.grip, [motion]);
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

    // Right: to the flask neck while swirling, moving with the flask.
    if (right.current) {
      tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
      tmp.taskPos.set(motion.x, NECK_Y, motion.z).add(grip.offset);
      const k = smooth(motion.grip);
      right.current.position.lerpVectors(tmp.idlePos, tmp.taskPos, k);
      right.current.quaternion.slerpQuaternions(tmp.idleQuat, rotations.grip, k);
      right.current.scale.setScalar(restScale + (1 - restScale) * k);
      right.current.visible = !hidden || motion.grip > 0.01;
    }
  });

  return (
    <>
      <group ref={left}>
        <HandModel side="left" gloved={gloved} curl={leftCurl} target={PINCH} />
      </group>
      <group ref={right}>
        <HandModel side="right" gloved={gloved} curl={rightCurl} target={GRIP} />
      </group>
    </>
  );
}

useGLTF.preload("/labs/titration/hands/right.glb");
useGLTF.preload("/labs/titration/hands/left.glb");
