"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { RELAXED, lerpPose, poseHand, type Pose } from "./hand-pose";
import { HANDS_LAYER } from "../stage/layers";

// First-person hands, for every lab: the MIT-licensed WebXR "generic-hand"
// models (public/labs/hands, see CREDITS.md), posed by bending the finger
// joints, in nitrile gloves or bare, with a lab-coat cuff and sleeve, and
// upper arms back to the shoulders when a hand is out at work. Each lab's
// hands component (titration/hands.tsx, density/density-hands.tsx) moves
// them: where they rest (riding with the camera at the bottom corners), and
// its own actions. The finger poses and the posing itself are in hand-pose.ts.

/** Test-script hook: a live grip pose for the right hand (to fit a grip without reloading). */
export type GripPoseHook = { __labGripPose?: Pose };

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
export function HandModel({ side, gloved, curl, target }: { side: "left" | "right"; gloved: boolean; curl?: () => number; target?: Pose | (() => Pose) }) {
  const { scene } = useGLTF(`/labs/hands/${side}.glb`);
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
  const appliedTarget = useRef<Pose | null>(null);
  useFrame(() => {
    if (!curl || !target) return;
    // Tuning hook (test scripts): a live grip pose for the right hand.
    const live = side === "right" ? (window as unknown as GripPoseHook).__labGripPose : undefined;
    const k = Math.round(curl() * 50) / 50;
    const goal = typeof target === "function" ? target() : target;
    if (k === applied.current && goal === appliedTarget.current && !live) return;
    applied.current = k;
    appliedTarget.current = goal;
    poseHand(model, lerpPose(RELAXED, live ?? goal, k));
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
export const SLEEVE_FADE = { left: { value: 0 }, right: { value: 0 } };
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
export const NEAR = 0.44;
/** The resting hands are drawn a bit smaller than life so they don't crowd the view. */
export const REST_SIZE = 0.58;
export type Placement = { wrist: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
const DEFAULT_PLACEMENT: Record<"left" | "right", Placement> = {
  right: { wrist: new THREE.Vector3(0.205, -0.125, -0.42), fingers: new THREE.Vector3(-0.32, 0.82, -0.46), back: new THREE.Vector3(0.35, 0.1, 0.93) },
  left: { wrist: new THREE.Vector3(-0.205, -0.125, -0.42), fingers: new THREE.Vector3(0.32, 0.82, -0.46), back: new THREE.Vector3(-0.35, 0.1, 0.93) },
};

/** Dev tuning: ?hand=wx,wy,wz,fx,fy,fz,bx,by,bz (right hand; the left mirrors it). */
export function placement(): Record<"left" | "right", Placement> {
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

const armTmp = { elbow: new THREE.Vector3(), shoulder: new THREE.Vector3(), forward: new THREE.Vector3() };
/** Runs an upper arm from the hand's elbow to the shoulder (side −1 left, 1 right), while the hand is out at full size. */
export function placeArm(arm: { upper: THREE.Mesh | null; elbow: THREE.Mesh | null }, hand: THREE.Group | null, side: number, camera: THREE.Camera, offBody: boolean) {
  // No upper arm: the forearm's sleeve fades out instead of ending.
  const fade = SLEEVE_FADE[side > 0 ? "right" : "left"];
  fade.value = 1;
  if (!hand || !arm.upper || !arm.elbow) return;
  const s = hand.scale.x;
  // Only once the hand is out at full size: any thinner, the arm shows as a stick behind the sleeve's open end.
  const show = hand.visible && s > 0.9 && !offBody;
  arm.upper.visible = show;
  arm.elbow.visible = show;
  if (!show) return;
  const r = 0.05 * s;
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
export function slot<T extends object, K extends keyof T>(slots: T, key: K) {
  return (value: T[K]) => {
    slots[key] = value;
  };
}
export const X_AXIS = new THREE.Vector3(1, 0, 0);
export const Y_AXIS = new THREE.Vector3(0, 1, 0);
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
export const sleeve = new THREE.MeshStandardMaterial({ color: "#eef1f4", roughness: 0.85 });

export type ArmSlots = { upper: THREE.Mesh | null; elbow: THREE.Mesh | null };
/** An upper arm and its elbow (placed each frame by placeArm). */
export function Arm({ slots }: { slots: ArmSlots }) {
  return (
    <group>
      <mesh ref={slot(slots, "upper")} material={sleeve} visible={false} layers={HANDS_LAYER}>
        <cylinderGeometry args={[1, 1.1, 1, 24, 1, true]} />
      </mesh>
      <mesh ref={slot(slots, "elbow")} material={sleeve} visible={false} layers={HANDS_LAYER}>
        <sphereGeometry args={[1, 20, 14]} />
      </mesh>
    </group>
  );
}

useGLTF.preload("/labs/hands/right.glb");
useGLTF.preload("/labs/hands/left.glb");
