"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { SwirlMotion } from "./flow";
import { TILE_TOP } from "./geometry";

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
  index: [0, 1.0, 1.05, 0.6],
  middle: [0, 1.05, 1.1, 0.6],
  ring: [0, 1.1, 1.1, 0.6],
  pinky: [0, 1.15, 1.1, 0.55],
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

function HandModel({ side, gloved, grip }: { side: "left" | "right"; gloved: boolean; grip?: SwirlMotion }) {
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
  // Curl the fingers as the hand takes hold of the flask.
  const applied = useRef(0);
  useFrame(() => {
    if (!grip) return;
    const k = Math.round(grip.grip * 50) / 50;
    if (k === applied.current) return;
    applied.current = k;
    poseHand(model, lerpPose(RELAXED, GRIP, k));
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

/** Right hand on the flask neck: wrist offset from the neck center, finger and back directions (world). */
type GripPlacement = { offset: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
const DEFAULT_GRIP: GripPlacement = {
  // Back of the hand toward the student, palm on the front of the neck,
  // fingers wrapping round its left side; the forearm comes down to the right.
  offset: new THREE.Vector3(0.07, -0.026, 0.055),
  fingers: new THREE.Vector3(-0.88, 0.25, -0.4),
  back: new THREE.Vector3(0.4, 0, 1),
};
const NECK_Y = TILE_TOP + 0.128;

/** Dev tuning: ?grip=ox,oy,oz,fx,fy,fz,bx,by,bz. */
function gripPlacement(): GripPlacement {
  if (typeof window === "undefined") return DEFAULT_GRIP;
  const n = new URLSearchParams(window.location.search).get("grip")?.split(",").map(Number);
  if (!n || n.length !== 9 || n.some((v) => !Number.isFinite(v))) return DEFAULT_GRIP;
  return { offset: new THREE.Vector3(n[0], n[1], n[2]), fingers: new THREE.Vector3(n[3], n[4], n[5]), back: new THREE.Vector3(n[6], n[7], n[8]) };
}

/**
 * The hands. At the bench, both rest at the bottom corners, following the
 * camera. In the close-up views they drop out of sight, unless an action
 * needs one: swirling brings the right hand to the flask neck (from any
 * view), where it wraps its fingers round it and moves with the flask.
 */
export function FirstPersonHands({ gloved, motion, resting }: { gloved: boolean; motion: SwirlMotion; resting: boolean }) {
  const camera = useThree((s) => s.camera);
  const leftRig = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const t = useRef(0);
  const drop = useRef(0);
  const place = useMemo(() => placement(), []);
  const grip = useMemo(() => gripPlacement(), []);
  // The left model is a mirror image: its back of the hand is −x, not +x.
  const rotations = useMemo(
    () => ({
      right: aim(place.right.fingers, place.right.back),
      left: aim(place.left.fingers, place.left.back.clone().negate()),
      grip: aim(grip.fingers, grip.back),
    }),
    [place, grip],
  );
  const tmp = useMemo(
    () => ({ idlePos: new THREE.Vector3(), idleQuat: new THREE.Quaternion(), gripPos: new THREE.Vector3(), sway: new THREE.Vector3() }),
    [],
  );

  useFrame((_, dt) => {
    t.current += dt;
    // Lowered out of view in the close-up views.
    drop.current += ((resting ? 0 : 1) - drop.current) * (1 - Math.exp(-dt * 6));
    const hidden = drop.current > 0.98;
    // A slight idle sway, like breathing, plus the lowering (camera space).
    tmp.sway.set(0, Math.sin(t.current * 1.3) * 0.0012 - drop.current * 0.09, 0).applyQuaternion(camera.quaternion);
    if (leftRig.current) {
      leftRig.current.position.copy(camera.position).add(tmp.sway);
      leftRig.current.quaternion.copy(camera.quaternion);
      leftRig.current.visible = !hidden;
    }
    if (!right.current) return;
    // Resting: in front of the camera, drawn close and small.
    tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
    tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
    // Gripping: at the flask neck, true size, moving with the flask.
    tmp.gripPos.set(motion.x, NECK_Y, motion.z).add(grip.offset);
    const k = motion.grip * motion.grip * (3 - 2 * motion.grip); // smoothstep
    right.current.position.lerpVectors(tmp.idlePos, tmp.gripPos, k);
    right.current.quaternion.slerpQuaternions(tmp.idleQuat, rotations.grip, k);
    right.current.scale.setScalar(NEAR * REST_SIZE + (1 - NEAR * REST_SIZE) * k);
    right.current.visible = !hidden || motion.grip > 0.01;
  });

  return (
    <>
      <group ref={leftRig}>
        <group position={place.left.wrist.clone().multiplyScalar(NEAR)} quaternion={rotations.left} scale={NEAR * REST_SIZE}>
          <HandModel side="left" gloved={gloved} />
        </group>
      </group>
      <group ref={right}>
        <HandModel side="right" gloved={gloved} grip={motion} />
      </group>
    </>
  );
}

useGLTF.preload("/labs/titration/hands/right.glb");
useGLTF.preload("/labs/titration/hands/left.glb");
