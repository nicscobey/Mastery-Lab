"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { RELAXED, lerpPose, poseHand, type Pose } from "./hand-pose";
import { HANDS_LAYER } from "../stage/layers";
import type { Side } from "./grips";
import { forearm } from "./reach";
import { dimMaterial } from "./dim-light";

// First-person hands, for every lab: the MIT-licensed WebXR "generic-hand"
// models (public/labs/hands, see CREDITS.md), posed by bending the finger
// joints, in nitrile gloves or bare, with a lab-coat sleeve that always comes
// from the student's own side: the left arm from the lower left corner of the
// screen, the right from the lower right (reach.ts; pointArm). Each lab's
// hands component (titration/hands.tsx, density/density-hands.tsx) moves
// them: where they rest (riding with the camera at the bottom corners), and
// its own actions. The finger poses and the posing itself are in hand-pose.ts.

/** Test-script hook: a live grip pose for the right hand (to fit a grip without reloading). */
export type GripPoseHook = { __labGripPose?: Pose };

/**
 * The hand model runs on 22 mm past the wrist joint to an open rim. The
 * forearm bends at the wrist, so that end is rounded off, drawn in toward
 * the wrist's axis the further it goes: like a ball in a socket, it stays
 * inside the forearm whichever way the wrist bends. The geometry is shared
 * by every copy of the model: done once.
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
      if (past <= 0) continue;
      const k = Math.sqrt(Math.max(0, 1 - (past / 0.0225) ** 2));
      pos.setX(i, wrist.x + (pos.getX(i) - wrist.x) * k);
      pos.setZ(i, wrist.z + (pos.getZ(i) - wrist.z) * k);
    }
    pos.needsUpdate = true;
  });
}

/** Lets the glove dissolve as it comes right up to the eyes (`uNear` 1 … 0), pixel by pixel, still drawn as a solid. */
const DISSOLVE = "if (uNear < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uNear) discard;";
function dissolves(m: THREE.Material, near: { value: number }) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNear = near;
    shader.fragmentShader =
      "uniform float uNear;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n${DISSOLVE}`,
      );
  };
  m.customProgramCacheKey = () => "lab-glove";
}

/** `arm` is its forearm, aimed each frame by pointArm. `curl` (read each frame, 0…1) blends the fingers from relaxed to `target`. */
export function HandModel({ side, gloved, plain = false, arm, curl, target }: { side: "left" | "right"; gloved: boolean; /** Gloved, in the hologram labs' dark room: lit in a quicker way that looks the same there (dim-light.ts). */ plain?: boolean; arm: ArmSlots; curl?: () => number; target?: Pose | (() => Pose) }) {
  const { scene } = useGLTF(`/labs/hands/${side}.glb`);
  const model = useMemo(() => {
    const m = cloneSkinned(scene);
    tuckGloveEnd(m);
    poseHand(m, RELAXED);
    return m;
  }, [scene]);
  const material = useMemo(
    () => {
      if (gloved && plain) return dimMaterial({ color: "#4f6ad0", roughness: 0.5, sheen: 0.037 }, { uNear: arm.near }, "uniform float uNear;", DISSOLVE);
      const m = gloved
        ? new THREE.MeshPhysicalMaterial({ color: "#4f6ad0", roughness: 0.5, sheen: 0.7, sheenColor: new THREE.Color("#a8b8ff"), sheenRoughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4 })
        : new THREE.MeshPhysicalMaterial({ color: "#d8a487", roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color("#ffd2bf"), sheenRoughness: 0.6 });
      dissolves(m, arm.near);
      return m;
    },
    [gloved, plain, arm],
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
      {/* The gloved forearm and lab-coat sleeve, running back from the wrist (+y until pointArm bends the wrist).
          Centered on the glove's wrist, which sits a little toward the thumb side (mirrored left and right). */}
      <group position={wrist.clone().add(new THREE.Vector3(side === "left" ? 0.0007 : -0.0007, 0, 0.001))}>
        {/* The wrist bends in two places, half at each, so it curves instead of folding. */}
        <group ref={slot(arm, "wrist")}>
          {gloved && <mesh scale={[0.0187, 1, 0.0266]} geometry={WRIST_PART} material={material} />}
          <group ref={slot(arm, "forearm")} position={[0, WRIST_LENGTH, 0]}>
            {gloved && <mesh scale={[0.0195, 1, 0.0275]} geometry={FOREARM} material={material} />}
            <mesh ref={slot(arm, "sleeve")} position={[0.002, SLEEVE_FROM, 0]} geometry={SLEEVE} material={(plain ? DIM_SLEEVES : SLEEVES)[side]} renderOrder={SLEEVE_ORDER} />
          </group>
        </group>
      </group>
    </group>
  );
}

/** Where the sleeve starts, past the wrist (hand space). */
const SLEEVE_FROM = 0.03;
/** The sleeve, one unit long (stretched to the arm's length by pointArm), widening toward the elbow, with rings along it for its light to be worked out at (dim-light.ts). */
const SLEEVE = new THREE.CylinderGeometry(0.05, 0.036, 1, 32, 16).translate(0, 0.5, 0);
/** Drawn after everything else that's see-through: the light, glass and water behind it show through as it fades. */
const SLEEVE_ORDER = 8;
/**
 * How much of the arm shows (Nic, 2026-12-26): a simple gradient from the
 * wrist, in every lab; a whole arm drawn to its corner looked far too long.
 * It's solid up to FROM, just past the cuff, and gone by TO, a hand's length
 * on. They're measured across the picture from the wrist (in hand space
 * meters), so it's as short when it comes toward the student as from the side.
 */
const FADE_FROM = 0.06;
const FADE_TO = 0.2;
/** For each arm: where its wrist is in the picture (x and y over depth) and its depth in hand space, then how much of the sleeve shows (0 … 1). Set each frame by pointArm. */
const SLEEVE_AT = { left: { value: new THREE.Vector4(0, 0, 1, 1) }, right: { value: new THREE.Vector4(0, 0, 1, 1) } };
/** `seen` is the pixel's place from the camera (z: its depth). */
const sleeveAlpha = (seen: string) => `uSleeve.w * (1.0 - smoothstep(${FADE_FROM.toFixed(3)}, ${FADE_TO.toFixed(3)}, distance(${seen}.xy / ${seen}.z, uSleeve.xy) * uSleeve.z))`;
function sleeveMaterial(at: { value: THREE.Vector4 }) {
  // alphaTest: where it's faded away it's not drawn at all (no depth either).
  const m = new THREE.MeshStandardMaterial({ color: "#eef1f4", roughness: 0.85, transparent: true, alphaTest: 0.01 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSleeve = at;
    shader.fragmentShader =
      "uniform vec4 uSleeve;\n" +
      shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>\ndiffuseColor.a *= ${sleeveAlpha("vViewPosition")};`);
  };
  m.customProgramCacheKey = () => "lab-sleeve";
  return m;
}
const SLEEVES = { left: sleeveMaterial(SLEEVE_AT.left), right: sleeveMaterial(SLEEVE_AT.right) };
const dimSleeve = (at: { value: THREE.Vector4 }) =>
  dimMaterial({ color: "#eef1f4", roughness: 0.85, sheen: 0.022 }, { uSleeve: at }, "uniform vec4 uSleeve;", `alpha = ${sleeveAlpha("vSeen")};\nif (alpha < 0.01) discard;`, { transparent: true });
const DIM_SLEEVES = { left: dimSleeve(SLEEVE_AT.left), right: dimSleeve(SLEEVE_AT.right) };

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

/** A hand's wrist and forearm (each bent half of the way), its sleeve, and how much of the glove shows (0 … 1). */
export type ArmSlots = { wrist: THREE.Group | null; forearm: THREE.Group | null; sleeve: THREE.Mesh | null; near: { value: number } };
export const noArm = (): ArmSlots => ({ wrist: null, forearm: null, sleeve: null, near: { value: 1 } });
const aimed = { q: new THREE.Quaternion(), length: 0, seen: new THREE.Vector3(), show: 1, near: 1 };
const STRAIGHT = new THREE.Quaternion();
/**
 * Runs a hand's forearm toward its own lower corner of the screen (reach.ts).
 * Call it each frame, once the hand is placed; `working` is 0 for a hand at
 * rest … 1 out at work.
 */
export function pointArm(arm: ArmSlots, side: Side, hand: THREE.Group | null, working: number, camera: THREE.Camera) {
  if (!hand || !arm.wrist || !arm.forearm || !arm.sleeve) return;
  forearm(side, hand, hand.scale.x, working, camera as THREE.PerspectiveCamera, aimed);
  arm.wrist.quaternion.slerpQuaternions(STRAIGHT, aimed.q, 0.5);
  arm.forearm.quaternion.copy(arm.wrist.quaternion);
  arm.near.value = aimed.near;
  arm.sleeve.scale.y = aimed.length;
  arm.sleeve.visible = aimed.show > 0.01;
  // (−x: the shader looks from the pixel to the eye.)
  const depth = Math.max(-aimed.seen.z, 1e-3);
  SLEEVE_AT[side].value.set(-aimed.seen.x / depth, -aimed.seen.y / depth, depth / hand.scale.x, aimed.show);
}

/** Where a hand rests now: in its lower corner whatever the shape of the screen, and smaller on a narrow one (camera space). */
export function restAt(place: Placement, camera: THREE.Camera, out: THREE.Vector3): number {
  const wide = (camera as THREE.PerspectiveCamera).aspect / PLACED_ON;
  const size = THREE.MathUtils.clamp(wide, 0.55, 1);
  out.copy(place.wrist);
  out.x *= wide;
  return NEAR * REST_SIZE * size;
}
/** The screen shape the resting places were set on (width over height). */
const PLACED_ON = 1.6;

/** A ref callback that keeps the object in `slots[key]`. */
export function slot<T extends object, K extends keyof T>(slots: T, key: K) {
  return (value: T[K]) => {
    slots[key] = value;
  };
}
export const X_AXIS = new THREE.Vector3(1, 0, 0);
/**
 * The gloved forearm, from the wrist up into the sleeve (y toward the elbow;
 * scaled to the wrist's oval, wider across than through). Its hand end is a
 * round cap centered on the wrist joint, so whichever way the wrist bends
 * there's only smooth blue where it meets the glove, never an open edge.
 */
const armPart = (past: [number, number][]) => new THREE.LatheGeometry(
  [
    [0, -0.024],
    [0.38, -0.0222],
    [0.71, -0.0172],
    [0.93, -0.0092],
    [1.03, 0],
    ...past,
  ].map(([r, y]) => new THREE.Vector2(r, y)),
  40,
);
/** From the wrist joint to where the forearm bends the rest of the way. */
const WRIST_LENGTH = 0.034;
const WRIST_PART = armPart([[1.04, 0.014], [1.05, WRIST_LENGTH]]);
/** The end of the glove, closed, just inside the cuff: short, so it doesn't show through the sleeve as that fades. */
const FOREARM = armPart([[1.06, 0.006], [1.08, 0.014], [0.8, 0.02], [0, 0.022]]);
useGLTF.preload("/labs/hands/right.glb");
useGLTF.preload("/labs/hands/left.glb");
