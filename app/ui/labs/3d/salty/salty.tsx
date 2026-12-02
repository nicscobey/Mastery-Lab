"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Gesture, Mood, Target } from "@/lib/labs/titration/guide";
import type { Quality } from "../quality";
import { FurMesh, furAttributes, useFurMaterials, type FurMaterials, type FurStyle } from "./fur";
import { COLORS, EYE, HINGE, MORPHS, MUZZLE_SCALE, aroundHead, earGeometry, gogglesGeometry, headGeometry, jawGeometry, mz, noseGeometry } from "./head";
import { SHOULDER, armGeometry, bodyGeometry, jerseyGeometry, type JerseyLayout } from "./body";
import {
  ARM_BONE,
  ARM_SIDES,
  PAW_SCALE,
  POSES,
  boneOf,
  createSkeleton,
  newArmPose,
  plushBodyGeometry,
  plushBodySdf,
  plushPawGeometry,
  poseArmBones,
  posePaw as posePawBones,
  restGoal,
  restPose,
  solveArm,
  type ArmGoal,
  type ArmPose,
  type PawPose,
} from "./rig";
import { bar } from "../bench-props";
import { jerseyTextures } from "./jersey";

// Salty, the Pacifica wolf: the student's lab partner in guided mode. He
// stands across the island from the student, paws resting on the service
// spine, in his Pacifica jersey and safety goggles. He's built in code (no
// model files): a sculpted, shell-furred head (head.ts, fur.tsx), an
// athlete's torso and arms (body.ts) in a fitted jersey (jersey.ts), and arms placed by two-bone IK, so he can point at
// things on the bench, wave, cheer, think and so on.
//
// He's alive between lines too: he breathes, blinks, glances about, follows
// what the student is doing, and his jaw moves with the text as it appears.

export const SALTY_LAYER = 2;
/** Where he stands (bench top is y = 0); he faces +z, toward the student. */
export const SALTY_POSITION = new THREE.Vector3(-0.6, 0, -0.71);
/** A little under life size, so he doesn't crowd the bench. */
const SALTY_SCALE = 0.92;
/** Head pivot (top of the neck) and head center, in his torso's space. */
const NECK_PIVOT = new THREE.Vector3(0, 0.5, 0.02);
const HEAD_OFFSET = new THREE.Vector3(0, 0.09, 0.03);
/** His head is big, mascot style (like the suit's). */
const HEAD_SCALE = 1.55;

export type SaltyProps = {
  quality: Quality;
  /** Strand fur (shells) or plush (one smooth surface: much lighter). */
  furStyle: FurStyle;
  mood: Mood;
  gesture: Gesture;
  /** Where he points or looks while saying the current line. */
  at: Target | null;
  /** A line is on screen (otherwise he's waiting for the student). */
  speaking: boolean;
  /** Changes with every new line: restarts gestures and glances. */
  lineKey: number;
  /** Between lines: what he keeps an eye on while the student works. */
  watch: Target | null;
  /** Mouth opening for speech (0…1), written by the dialogue panel. */
  voice: React.RefObject<number>;
  /** World positions of the things he can point at (the student is the camera). */
  targets: Record<Exclude<Target, "student">, THREE.Vector3>;
  /** His head, for the portrait camera. */
  /** Filled in with his head and the portrait's own pose (see PortraitPose). */
  headRef: React.RefObject<PortraitPose | null>;
  onClick: () => void;
};

// ---------------------------------------------------------------- expressions

type Face = { brow: number; inner: number; furrow: number; smile: number; jaw: number; ears: number; lid: number; tongue: number; tilt: number };
const FACES: Record<Mood, Face> = {
  happy: { brow: 0.35, inner: 0, furrow: 0, smile: 0.9, jaw: 0.08, ears: 0, lid: 1, tongue: 1, tilt: 0.03 },
  confident: { brow: 0.1, inner: 0, furrow: 0.3, smile: 0.6, jaw: 0.02, ears: -0.1, lid: 0.86, tongue: 0, tilt: -0.02 },
  excited: { brow: 0.95, inner: 0.15, furrow: 0, smile: 1, jaw: 0.18, ears: -0.15, lid: 1.15, tongue: 1, tilt: 0.05 },
  focused: { brow: 0, inner: 0, furrow: 0.75, smile: 0.12, jaw: 0, ears: -0.2, lid: 0.82, tongue: 0, tilt: 0 },
  worried: { brow: 0.15, inner: 1, furrow: 0, smile: 0, jaw: 0.05, ears: 0.9, lid: 1.06, tongue: 0, tilt: 0.06 },
  thinking: { brow: 0.45, inner: 0.3, furrow: 0.2, smile: 0.25, jaw: 0, ears: 0.25, lid: 0.9, tongue: 0, tilt: 0.14 },
};
/** Between lines: relaxed and friendly. */
const WAITING: Face = { brow: 0.15, inner: 0, furrow: 0, smile: 0.55, jaw: 0.03, ears: 0, lid: 0.96, tongue: 0.5, tilt: 0 };

/** How long a gesture lasts before his paws go back to the rail, seconds (Infinity: the whole line). */
const GESTURE_TIME: Record<Gesture, number> = { rest: 0, wave: 2.4, point: 2.8, cheer: 2.1, think: Infinity, scratch: 2.4, thumbs: 2.2 };

// ---------------------------------------------------------------- paws

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/**
 * Fangs (head space, on the enlarged muzzle): upper ones hang down, lower
 * ones (jaw space) stand up. The lower ones sit further in (nearer the
 * middle) and both are short, so seen from the front they interlock side by
 * side instead of lining up into one tooth from lip to lip.
 */
const upperFang = (s: number) => mz([s * 0.0128, -0.0606, 0.124]);
const lowerFang = (s: number) => {
  const [x, y, z] = mz([s * 0.0072, -0.0572, 0.119]);
  return [x - HINGE[0], y - HINGE[1], z - HINGE[2]] as [number, number, number];
};

/** Where a hand goes for a gesture (his space: x to his left, y up, z toward the student). */
function armGoal(gesture: Gesture, s: number, t: number, target: THREE.Vector3 | null, shoulder: THREE.Vector3): ArmGoal {
  const rest = restGoal(s);
  switch (gesture) {
    case "wave":
      if (s > 0) return rest;
      return {
        wrist: v(s * 0.3, 0.6 + 0.008 * Math.sin(t * 13), 0.12),
        fingers: v(s * 0.12 + 0.55 * Math.sin(t * 13), 1, 0.05),
        palm: v(0, 0, 1),
        pole: v(s * 0.9, -0.5, -0.1),
        pose: POSES.open,
      };
    case "point": {
      if (!target || Math.sign(target.x || 1) !== s) return rest;
      const dir = target.clone().sub(shoulder).normalize();
      const wrist = shoulder.clone().addScaledVector(dir, 0.36);
      wrist.y = Math.max(wrist.y, 0.21);
      wrist.z = Math.max(wrist.z, 0.2);
      return { wrist, fingers: target.clone().sub(wrist).normalize(), palm: v(-s * 0.3, -1, 0), pole: v(s * 0.6, -0.7, -0.2), pose: POSES.point };
    }
    case "cheer":
      return {
        wrist: v(s * 0.24, 0.73 + 0.022 * Math.sin(t * 9 + s), 0.06),
        fingers: v(s * 0.15, 1, 0.1),
        palm: v(0, 0, 1),
        pole: v(s * 1, -0.2, 0),
        pose: POSES.fist,
      };
    case "think":
      if (s > 0) return rest;
      return { wrist: v(-0.035, 0.455, 0.176), fingers: v(0.25, 0.9, 0.35), palm: v(0.3, 0, -1), pole: v(s * 0.2, -1, 0.3), pose: POSES.chin };
    case "scratch": {
      if (s > 0) return rest;
      const wiggle = Math.sin(t * 16) * 0.25;
      return {
        wrist: v(-0.13, 0.665 + Math.sin(t * 8) * 0.006, -0.03),
        fingers: v(0.55, 0.45, -0.1),
        palm: v(1, 0, 0),
        pole: v(s * 1, 0.2, 0.3),
        pose: { ...POSES.scratch, index: [0.7 + wiggle, 0.8 + wiggle], fingers: [0.75 + wiggle, 0.85 + wiggle] },
      };
    }
    case "thumbs":
      if (s < 0) return rest;
      return { wrist: v(0.17, 0.4, 0.26), fingers: v(-0.1, 0, 1), palm: v(-s, 0, 0), pole: v(s * 0.5, -0.9, -0.2), pose: POSES.thumbs };
    default:
      return rest;
  }
}

// ---------------------------------------------------------------- geometry

type Paint = (p: THREE.Vector3, n: THREE.Vector3) => { color: THREE.Color; length: number; flow: THREE.Vector3 };
const lying = (n: THREE.Vector3, d: THREE.Vector3, k: number) => {
  const f = d.clone().addScaledVector(n, -d.dot(n));
  return f.lengthSq() < 1e-8 ? f : f.normalize().multiplyScalar(k);
};
const plain = (color: THREE.Color, length: number, flow = v(0, -1, 0)): Paint => (_p, n) => ({ color, length, flow: lying(n, flow, 0.8) });
/** A capsule from its top joint (origin) down to `length` along −y. */
const limb = (r: number, length: number, paint: Paint, radial = 20) =>
  furAttributes(new THREE.CapsuleGeometry(r, length, 6, radial, 4).translate(0, -length / 2, 0), paint);

/** The skinned body and paws (plush), sculpted in the skeleton's rest pose. */
function plushGeometry(quality: Quality) {
  const { matrices } = restPose(createSkeleton());
  const { sdf } = plushBodySdf(matrices);
  const cell = quality === "high" ? 0.004 : quality === "medium" ? 0.0048 : 0.006;
  const pawCell = quality === "high" ? 0.0012 : quality === "medium" ? 0.0015 : 0.002;
  return {
    body: plushBodyGeometry(matrices, cell),
    paws: ARM_SIDES.map((_, arm) => plushPawGeometry(matrices, arm, pawCell)),
    /** What's under the jersey. */
    under: (x: number, y: number, z: number) => sdf(x, y, z, null),
  };
}

function useSaltyGeometry(quality: Quality, furStyle: FurStyle) {
  const detail = quality === "high" ? 84 : quality === "medium" ? 68 : 52;
  return useMemo(() => {
    const white = COLORS.white;
    const head = headGeometry(detail);
    const jaw = jawGeometry(Math.round(detail * 0.55));
    const nose = noseGeometry();
    const ear = earGeometry();

    // Torso, arms and jersey (body.ts). Strand fur: rigid parts (shells can't
    // be skinned). Plush: the torso and arms one skinned surface, and each
    // paw another, so shoulders, elbows, wrists and knuckles bend smoothly (rig.ts).
    const strands = furStyle === "strands";
    const body = strands ? bodyGeometry(quality === "high" ? 64 : quality === "medium" ? 52 : 40) : null;
    const { upper, fore } = strands ? armGeometry(quality === "low" ? 24 : 32) : { upper: null, fore: null };
    const plush = strands ? null : plushGeometry(quality);
    // Fitted to the plush body, its armholes clear the shoulders.
    const jersey = jerseyGeometry(plush?.under);
    const palm = furAttributes(new THREE.SphereGeometry(1, 28, 18).scale(0.029, 0.033, 0.016).translate(0, -0.026, 0), plain(white, 0.004));
    const finger1 = limb(0.0092, 0.019, plain(white, 0.003), 14);
    const finger2 = limb(0.0084, 0.014, plain(white, 0.0026), 14);
    const thumb1 = limb(0.0095, 0.016, plain(white, 0.003), 14);
    const thumb2 = limb(0.0088, 0.012, plain(white, 0.0026), 14);

    // Eyes: white, blue iris (with pupil and limbal ring), a clear cornea for highlights.
    const sclera = new THREE.SphereGeometry(EYE.r, 40, 24);
    // Iris: a cap of the eyeball (just outside it), mapped flat from the front.
    const irisAngle = 0.86;
    const irisR = EYE.r * Math.sin(irisAngle);
    const iris = new THREE.SphereGeometry(EYE.r * 1.004, 48, 16, 0, Math.PI * 2, 0, irisAngle).rotateX(Math.PI / 2);
    {
      const pos = iris.getAttribute("position");
      const uv = iris.getAttribute("uv");
      for (let i = 0; i < pos.count; i += 1) uv.setXY(i, 0.5 + pos.getX(i) / (2 * irisR), 0.5 + pos.getY(i) / (2 * irisR));
    }
    const cornea = new THREE.SphereGeometry(EYE.r * 1.025, 40, 24);
    const lid = (upperLid: boolean) => {
      const g = new THREE.SphereGeometry(EYE.r * 1.1, 48, 14, 0, Math.PI * 2, upperLid ? 0 : Math.PI / 2, Math.PI / 2);
      const pos = g.getAttribute("position");
      const colors = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i += 1) {
        const elev = Math.abs(Math.asin(THREE.MathUtils.clamp(pos.getY(i) / (EYE.r * 1.1), -1, 1)));
        c.copy(COLORS.black).lerp(upperLid ? COLORS.cream : COLORS.white, THREE.MathUtils.smoothstep(elev, 0.12, 0.3));
        colors.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return g;
    };
    const upperLid = lid(true);
    const lowerLid = lid(false);
    // Mouth: dark inside, tongue, fangs.
    // (Sized for the base muzzle, then enlarged and moved with it: see mz.)
    const [mx, my, mzs] = MUZZLE_SCALE;
    const mouth = new THREE.SphereGeometry(1, 32, 16).scale(0.025 * mx, 0.009 * my, 0.058 * mzs).translate(...mz([0, -0.057, 0.07]));
    const tongueAt = mz([0, -0.0615, 0.082]);
    const tongue = new THREE.SphereGeometry(1, 32, 16)
      .scale(0.0195 * mx, 0.0062 * my, 0.05 * mzs)
      .translate(tongueAt[0] - HINGE[0], tongueAt[1] - HINGE[1], tongueAt[2] - HINGE[2]);
    const fang = new THREE.ConeGeometry(0.0024, 0.0085, 12);
    const lowerFangGeo = new THREE.ConeGeometry(0.0019, 0.006, 12);
    const claw = new THREE.ConeGeometry(0.0034, 0.009, 10).rotateX(Math.PI).translate(0, -0.0045, 0);

    // Safety glasses like the student's: a clear wrap-around lens under a navy
    // brow bar, no frame below, and navy temple arms running back along the
    // sides of his head, each with a green ratchet section and a green tip.
    const goggles = gogglesGeometry();
    const browY = (p: THREE.Vector3) => p.y - 0.006;
    const brow = bar(
      goggles.top.map((p) => new THREE.Vector3(p.x * 1.008, browY(p), p.z * 1.008)),
      0.006,
      0.0085,
    );
    const temples = [-1, 1].map((s) => {
      const end = goggles.top[s < 0 ? 0 : goggles.top.length - 1];
      const pts = aroundHead(browY(end) + 0.001, -0.012, 0.007, s * (goggles.ends - 0.02), s * (goggles.ends + 1.05), 20);
      return { arm: bar(pts, 0.0045, 0.008), ratchet: bar(pts.slice(2, 8), 0.0056, 0.0095), tip: bar(pts.slice(15), 0.0052, 0.0088) };
    });
    const hit = new THREE.CapsuleGeometry(0.2, 0.42, 4, 12);
    return { head, jaw, nose, ear, body, plush, jersey: jersey.geometry, layout: jersey.layout, upper, fore, palm, finger1, finger2, thumb1, thumb2, sclera, iris, irisR, cornea, upperLid, lowerLid, mouth, tongue, fang, lowerFang: lowerFangGeo, claw, hit, goggles, brow, temples };
  }, [detail, quality, furStyle]);
}
type SaltyGeometry = ReturnType<typeof useSaltyGeometry>;

function irisTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, size * 0.12, c, c, c);
  g.addColorStop(0, "#9fd6f7");
  g.addColorStop(0.45, "#4fa3e3");
  g.addColorStop(0.85, "#1f6fbf");
  g.addColorStop(1, "#0f2f57");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Fibers radiating from the pupil.
  for (let i = 0; i < 260; i += 1) {
    const a = (i / 260) * Math.PI * 2 + Math.random() * 0.02;
    const r0 = size * (0.18 + Math.random() * 0.05);
    const r1 = size * (0.36 + Math.random() * 0.12);
    ctx.strokeStyle = Math.random() < 0.5 ? "rgba(220,240,255,0.22)" : "rgba(10,40,80,0.25)";
    ctx.lineWidth = 1 + Math.random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }
  // Limbal ring and pupil.
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = "rgba(8,22,40,0.85)";
  ctx.beginPath();
  ctx.arc(c, c, c - size * 0.025, 0, Math.PI * 2);
  ctx.stroke();
  const p = ctx.createRadialGradient(c, c, size * 0.15, c, c, size * 0.19);
  p.addColorStop(0, "#050608");
  p.addColorStop(1, "rgba(5,6,8,0)");
  ctx.fillStyle = p;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.19, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function useSaltyMaterials(layout: JerseyLayout) {
  const mats = useMemo(() => {
    const { map } = jerseyTextures(layout);
    return {
      jersey: new THREE.MeshPhysicalMaterial({
        map,
        roughness: 0.62,
        sheen: 0.7,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color("#ffffff"),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        // Thin cloth seen from both sides: cast from the inside only, or its
        // inner face shadows its outer face in stripes (shadow acne).
        shadowSide: THREE.BackSide,
      }),
      sclera: new THREE.MeshPhysicalMaterial({ color: "#eae3d8", roughness: 0.3 }),
      iris: new THREE.MeshPhysicalMaterial({ map: irisTexture(), roughness: 0.4 }),
      // Black and additive: adds only its reflections (the wet shine of the eye).
      cornea: new THREE.MeshPhysicalMaterial({ color: "#000000", roughness: 0.04, clearcoat: 1, envMapIntensity: 3, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      lid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
      nose: new THREE.MeshPhysicalMaterial({ color: "#121214", roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.28 }),
      mouth: new THREE.MeshStandardMaterial({ color: "#2b1013", roughness: 0.6 }),
      tongue: new THREE.MeshPhysicalMaterial({ color: "#c45f6c", roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
      tooth: new THREE.MeshPhysicalMaterial({ color: "#f1ece0", roughness: 0.25, clearcoat: 0.5 }),
      claw: new THREE.MeshPhysicalMaterial({ color: "#2a2a2d", roughness: 0.3, clearcoat: 0.4 }),
      lens: new THREE.MeshPhysicalMaterial({ color: "#e8f3ff", transparent: true, opacity: 0.13, roughness: 0.04, clearcoat: 1, envMapIntensity: 2, depthWrite: false, side: THREE.DoubleSide }),
      navy: new THREE.MeshPhysicalMaterial({ color: "#003260", roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
      green: new THREE.MeshPhysicalMaterial({ color: "#009041", roughness: 0.4, clearcoat: 0.5 }),
      hidden: new THREE.MeshBasicMaterial({ visible: false }),
      // Draws nothing, but casts a shadow (for the furry part of his body).
      shadowOnly: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    };
  }, [layout]);
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => {
        const mm = m as THREE.MeshPhysicalMaterial;
        mm.map?.dispose();
        m.dispose();
      });
    },
    [mats],
  );
  return mats;
}
type SaltyMaterials = ReturnType<typeof useSaltyMaterials>;

// ---------------------------------------------------------------- rig

// The scene objects the animation moves, and its running state, live in one
// plain object (not React state): ref callbacks fill it in, and animate()
// updates it every frame.

/** A ref callback that keeps the object in `slots[key]`. */
function slot<T extends object, K extends keyof T>(slots: T, key: K) {
  return (value: T[K]) => {
    slots[key] = value;
  };
}

type G = THREE.Group | null;
type PawRig = {
  root: G;
  digits: { a: G; b: G }[];
  thumb: { splay: G; a: G; b: G };
};

type ArmState = {
  side: number;
  wrist: THREE.Vector3;
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  pole: THREE.Vector3;
  pose: PawPose;
  /** Strand fur: the rigid upper arm, forearm and paw (plush moves the skeleton instead). */
  upper: G;
  fore: G;
  paw: PawRig;
};

const newArm = (side: number): ArmState => {
  const rest = restGoal(side);
  return {
    side,
    wrist: rest.wrist.clone(),
    fingers: rest.fingers.clone().normalize(),
    palm: rest.palm.clone().normalize(),
    pole: rest.pole.clone(),
    pose: structuredClone(rest.pose),
    upper: null,
    fore: null,
    paw: { root: null, digits: [0, 1, 2].map(() => ({ a: null, b: null })), thumb: { splay: null, a: null, b: null } },
  };
};

type Life = {
  t: number;
  lineAt: number;
  lastKey: number;
  face: Face;
  voice: number;
  blink: number;
  nextBlink: number;
  blinkAt: number;
  saccade: THREE.Vector2;
  nextSaccade: number;
  glanceUntil: number;
  nextGlance: number;
  earFlick: [number, number];
  nextFlick: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  torsoYaw: number;
  eyeYaw: number;
  eyePitch: number;
};

type Rig = {
  torso: G;
  chest: G;
  neck: G;
  head: G;
  jaw: G;
  tongue: THREE.Mesh | null;
  ears: Record<number, G>;
  eyes: Record<number, G>;
  upperLids: Record<number, THREE.Mesh | null>;
  lowerLids: Record<number, THREE.Mesh | null>;
  morph: number[];
  arms: ArmState[];
  /** Plush: the skeleton the body and paws are skinned to, and each upper arm's rest turn. */
  skeleton: { bones: THREE.Bone[]; restUpperQ: THREE.Quaternion[] } | null;
  life: Life;
  tmp: {
    pose: ArmPose;
    torsoQ: THREE.Quaternion;
    target: THREE.Vector3;
    local: THREE.Vector3;
    pivot: THREE.Vector3;
    e: THREE.Euler;
    eye: THREE.Vector3;
    point: THREE.Vector3;
  };
};

function newRig(): Rig {
  return {
    torso: null,
    chest: null,
    neck: null,
    head: null,
    jaw: null,
    tongue: null,
    ears: {},
    eyes: {},
    upperLids: {},
    lowerLids: {},
    morph: MORPHS.map(() => 0),
    arms: [newArm(-1), newArm(1)],
    skeleton: null,
    life: {
      t: 0,
      lineAt: 0,
      lastKey: -1,
      face: { ...WAITING },
      voice: 0,
      blink: 0,
      nextBlink: 1.5,
      blinkAt: -1,
      saccade: new THREE.Vector2(),
      nextSaccade: 0.8,
      glanceUntil: 0,
      nextGlance: 5,
      earFlick: [0, 0],
      nextFlick: 4,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      torsoYaw: 0,
      eyeYaw: 0,
      eyePitch: 0,
    },
    tmp: {
      pose: newArmPose(),
      torsoQ: new THREE.Quaternion(),
      target: new THREE.Vector3(),
      local: new THREE.Vector3(),
      pivot: new THREE.Vector3(),
      e: new THREE.Euler(0, 0, 0, "YXZ"),
      eye: new THREE.Vector3(),
      point: new THREE.Vector3(),
    },
  };
}

function posePaw(rig: PawRig, pose: PawPose, side: number) {
  rig.digits.forEach((d, i) => {
    const [a, b] = i === 0 ? pose.index : pose.fingers;
    if (d.a) d.a.rotation.x = a;
    if (d.b) d.b.rotation.x = b;
  });
  const [splay, a, b] = pose.thumb;
  if (rig.thumb.splay) rig.thumb.splay.rotation.z = -side * splay;
  if (rig.thumb.a) rig.thumb.a.rotation.x = a;
  if (rig.thumb.b) rig.thumb.b.rotation.x = b;
}

const lerpPose = (out: PawPose, to: PawPose, k: number) => {
  out.index = [out.index[0] + (to.index[0] - out.index[0]) * k, out.index[1] + (to.index[1] - out.index[1]) * k];
  out.fingers = [out.fingers[0] + (to.fingers[0] - out.fingers[0]) * k, out.fingers[1] + (to.fingers[1] - out.fingers[1]) * k];
  out.thumb = [0, 1, 2].map((i) => out.thumb[i] + (to.thumb[i] - out.thumb[i]) * k) as [number, number, number];
};

const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** One frame of Salty: expression, gaze, blinking, speech, ears and arms. */
function animate(rig: Rig, props: SaltyProps, camera: THREE.Camera, rawDt: number) {
  const dt = Math.min(rawDt, 0.05);
  const { life: L, tmp, morph } = rig;
  L.t += dt;
  const t = L.t;
  if (props.lineKey !== L.lastKey) {
    L.lastKey = props.lineKey;
    L.lineAt = t;
    // A blink as his attention shifts.
    L.nextBlink = Math.min(L.nextBlink, t + 0.12);
  }
  const sinceLine = t - L.lineAt;
  const talking = props.speaking;
  const gesture = talking && sinceLine < GESTURE_TIME[props.gesture] ? props.gesture : "rest";
  const worldOf = (target: Target | null, out: THREE.Vector3) =>
    target === null || target === "student" ? out.copy(camera.position) : out.copy(props.targets[target]);

  // --- expression
  const goalFace = talking ? FACES[props.mood] : WAITING;
  const kf = ease(dt, 5);
  (Object.keys(goalFace) as (keyof Face)[]).forEach((k) => (L.face[k] += (goalFace[k] - L.face[k]) * kf));
  const f = L.face;
  L.voice += ((props.voice.current ?? 0) - L.voice) * ease(dt, 22);
  morph[0] = f.brow;
  morph[1] = f.inner;
  morph[2] = f.furrow;
  morph[3] = f.smile;

  // --- where to look
  let look: Target | null = "student";
  if (talking && props.at && props.at !== "student" && sinceLine < (gesture === "point" ? 2.4 : 1.6)) look = props.at;
  if (!talking && props.watch) {
    // Watching the student work, with a glance up at them now and then.
    if (t > L.nextGlance) {
      L.glanceUntil = t + 1.1;
      L.nextGlance = t + 4 + Math.random() * 4;
    }
    look = t < L.glanceUntil ? "student" : props.watch;
  }
  worldOf(look, tmp.target);
  rig.neck?.getWorldPosition(tmp.pivot);
  tmp.local.copy(tmp.target).sub(tmp.pivot);
  const yawAll = Math.atan2(tmp.local.x, tmp.local.z);
  const pitchAll = Math.atan2(tmp.local.y, Math.hypot(tmp.local.x, tmp.local.z));
  L.torsoYaw += (THREE.MathUtils.clamp(yawAll * 0.3, -0.22, 0.22) - L.torsoYaw) * ease(dt, 1.6);
  const kh = ease(dt, 4.2);
  L.headYaw += (THREE.MathUtils.clamp(yawAll - L.torsoYaw, -0.85, 0.85) - L.headYaw) * kh;
  L.headPitch += (THREE.MathUtils.clamp(pitchAll + L.voice * 0.03, -0.5, 0.35) - L.headPitch) * kh;
  const rollGoal = f.tilt + (gesture === "scratch" ? 0.12 : 0) + Math.sin(t * 0.37) * 0.015;
  L.headRoll += (rollGoal - L.headRoll) * ease(dt, 3);

  // --- torso: turn, breathe, sway
  if (rig.torso) {
    rig.torso.rotation.set(0.03 + Math.sin(t * 0.45 + 1) * 0.006, L.torsoYaw, Math.sin(t * 0.45) * 0.008);
    rig.torso.position.set(Math.sin(t * 0.45) * 0.003, 0, 0);
    rig.torso.updateMatrix();
  }
  if (rig.chest) {
    const breath = Math.sin(t * 1.55);
    rig.chest.scale.set(1 + breath * 0.004, 1 + breath * 0.003, 1 + breath * 0.012);
  }
  if (rig.neck) {
    tmp.e.set(-L.headPitch, L.headYaw, L.headRoll, "YXZ");
    rig.neck.quaternion.setFromEuler(tmp.e);
  }

  // --- eyes: the rest of the turn, plus small darting saccades
  if (t > L.nextSaccade) {
    L.saccade.set((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.05);
    L.nextSaccade = t + 0.4 + Math.random() * 1.6;
  }
  if (rig.head) {
    rig.head.updateWorldMatrix(true, false);
    tmp.eye.copy(tmp.target);
    rig.head.worldToLocal(tmp.eye);
    tmp.eye.y -= EYE.y;
    tmp.eye.z -= EYE.z;
    const ey = THREE.MathUtils.clamp(Math.atan2(tmp.eye.x, tmp.eye.z) + L.saccade.x, -0.4, 0.4);
    const ep = THREE.MathUtils.clamp(Math.atan2(tmp.eye.y, Math.hypot(tmp.eye.x, tmp.eye.z)) + L.saccade.y, -0.3, 0.3);
    const ke = ease(dt, 26);
    L.eyeYaw += (ey - L.eyeYaw) * ke;
    L.eyePitch += (ep - L.eyePitch) * ke;
  }
  Object.values(rig.eyes).forEach((e) => e?.rotation.set(-L.eyePitch, L.eyeYaw, 0, "YXZ"));

  // --- blinking
  if (t > L.nextBlink && L.blinkAt < 0) L.blinkAt = t;
  if (L.blinkAt >= 0) {
    const p = (t - L.blinkAt) / 0.15;
    L.blink = p < 0.4 ? p / 0.4 : Math.max(0, 1 - (p - 0.4) / 0.6);
    if (p >= 1) {
      L.blinkAt = -1;
      L.blink = 0;
      L.nextBlink = t + (Math.random() < 0.15 ? 0.25 : 2 + Math.random() * 3.5);
    }
  }
  // Lid edges, as angles above (+) or below (−) the middle of the eye.
  const upperOpen = 0.5 * f.lid + 0.02 + L.eyePitch * 0.55;
  const lowerOpen = -0.6 - (f.lid - 1) * 0.15 + L.eyePitch * 0.3 + f.smile * 0.06;
  const upperEl = THREE.MathUtils.lerp(upperOpen, -0.14, L.blink);
  const lowerEl = THREE.MathUtils.lerp(lowerOpen, -0.16, L.blink);
  Object.values(rig.upperLids).forEach((m) => m && (m.rotation.x = -upperEl));
  Object.values(rig.lowerLids).forEach((m) => m && (m.rotation.x = -lowerEl));

  // --- jaw and tongue: mood, plus speech
  if (rig.jaw) rig.jaw.rotation.x = THREE.MathUtils.clamp(f.jaw + L.voice * 0.14, 0, 0.3);
  if (rig.tongue) rig.tongue.position.z = f.tongue * 0.006 * Math.min(1, f.jaw * 6);

  // --- ears: mood, plus a flick now and then
  if (t > L.nextFlick) {
    L.earFlick[Math.random() < 0.5 ? 0 : 1] = 1;
    L.nextFlick = t + 4 + Math.random() * 6;
  }
  [0, 1].forEach((i) => {
    const g = rig.ears[i];
    if (!g) return;
    const s = i === 0 ? -1 : 1;
    L.earFlick[i] = Math.max(0, L.earFlick[i] - dt * 5);
    const flick = Math.sin(L.earFlick[i] * Math.PI) * 0.35;
    g.rotation.set(-0.12 - f.ears * 0.85 - flick, s * 0.22, -s * (0.3 + Math.max(0, f.ears) * 0.3) - s * flick * 0.3);
  });

  // --- arms
  const point = talking && props.at && props.at !== "student" ? worldOf(props.at, tmp.point).sub(SALTY_POSITION).divideScalar(SALTY_SCALE) : null;
  const ka = ease(dt, 6.5);
  const kp = ease(dt, 9);
  const sk = rig.skeleton;
  if (sk && rig.torso) {
    // The torso bone follows the torso (its turn, breathing sway).
    sk.bones[0].position.copy(rig.torso.position);
    sk.bones[0].quaternion.copy(rig.torso.quaternion);
  }
  if (rig.torso) tmp.torsoQ.copy(rig.torso.quaternion);
  rig.arms.forEach((arm, i) => {
    const s = arm.side;
    const P = tmp.pose;
    tmp.local.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    if (rig.torso) tmp.local.applyMatrix4(rig.torso.matrix);
    const goal = armGoal(gesture, s, sinceLine, point, tmp.local);
    arm.wrist.lerp(goal.wrist, ka);
    arm.fingers.lerp(goal.fingers.normalize(), ka).normalize();
    arm.palm.lerp(goal.palm.normalize(), ka).normalize();
    arm.pole.lerp(goal.pole, ka);
    lerpPose(arm.pose, goal.pose, kp);
    solveArm(s, arm, P, rig.torso?.matrix);
    if (sk) {
      poseArmBones(sk.bones, i, P, tmp.torsoQ, sk.restUpperQ[i]);
      posePawBones(sk.bones, i, arm.pose);
      return;
    }
    // Strand fur: rigid parts.
    if (arm.upper) {
      arm.upper.position.copy(P.shoulder);
      arm.upper.quaternion.copy(P.upperQ);
    }
    if (arm.fore) {
      arm.fore.position.copy(P.elbow);
      arm.fore.quaternion.copy(P.foreQ);
    }
    if (arm.paw.root) {
      arm.paw.root.position.copy(P.wrist);
      arm.paw.root.quaternion.copy(P.pawQ);
      posePaw(arm.paw, arm.pose, s);
    }
  });
}

/** Shows the head to the portrait camera. */
function shareHead(ref: React.RefObject<PortraitPose | null>, rig: Rig, pose: PortraitPose) {
  ref.current = rig.head ? pose : null;
}

/**
 * The portrait shows him on his own, not as he's posed in the room: just
 * before the portrait camera renders, his head is turned to face it, with
 * its own slow, natural movement (small nods, turns and tilts, a nod with
 * his speech), and his eyes on the viewer; then the room pose is put back.
 * His jaw, face and blinks are the same as in the room, so he still talks.
 */
export type PortraitPose = {
  head: THREE.Object3D;
  /** Turns him to the portrait camera. */
  face(): void;
  /** Puts back the room pose. */
  restore(): void;
};

function portraitPose(rig: Rig): PortraitPose {
  const neckQ = new THREE.Quaternion();
  const eyes: THREE.Euler[] = [new THREE.Euler(), new THREE.Euler()];
  const parentQ = new THREE.Quaternion();
  const goal = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "YXZ");
  return {
    get head() {
      return rig.head!;
    },
    face() {
      const neck = rig.neck;
      if (!neck?.parent) return;
      const L = rig.life;
      const t = L.t;
      neckQ.copy(neck.quaternion);
      // Two slow sines each, at unrelated rates, so it never visibly loops.
      const pitch = 0.03 + Math.sin(t * 0.53) * 0.03 + Math.sin(t * 1.31 + 0.7) * 0.01 + L.voice * 0.03;
      const yaw = Math.sin(t * 0.29) * 0.08 + Math.sin(t * 0.77 + 1) * 0.025;
      const roll = L.headRoll * 0.7 + Math.sin(t * 0.41 + 2) * 0.03;
      e.set(-pitch, yaw, roll, "YXZ");
      goal.setFromEuler(e);
      // He faces +z in the world (the portrait camera is in front of him).
      neck.parent.updateWorldMatrix(true, false);
      neck.parent.getWorldQuaternion(parentQ);
      neck.quaternion.copy(parentQ.invert().multiply(goal));
      // Eyes on the viewer: they turn back against the head's motion, plus his saccades.
      Object.values(rig.eyes).forEach((eye, i) => {
        if (!eye) return;
        eyes[i].copy(eye.rotation);
        eye.rotation.set(-(-pitch * 0.8 + L.saccade.y * 0.5), -yaw * 0.8 + L.saccade.x * 0.5, 0, "YXZ");
      });
    },
    restore() {
      rig.neck?.quaternion.copy(neckQ);
      Object.values(rig.eyes).forEach((eye, i) => eye?.rotation.copy(eyes[i]));
    },
  };
}

/** Puts every part on Salty's layer, so the portrait camera sees him (and only him). */
function onSaltyLayer(root: THREE.Object3D | null) {
  root?.traverse((o) => o.layers.enable(SALTY_LAYER));
}

// ---------------------------------------------------------------- parts

function Paw({ side, geo, mats, fur, rig }: { side: number; geo: SaltyGeometry; mats: SaltyMaterials; fur: FurMaterials; rig: PawRig }) {
  // The thumb is on the inside of each paw.
  const t = -side;
  const fingerX = [t * 0.017, 0, -t * 0.017];
  return (
    <group ref={slot(rig, "root")} scale={PAW_SCALE}>
      <FurMesh geometry={geo.palm} fur={fur} />
      {fingerX.map((x, i) => (
        <group key={x} position={[x, -0.05, -0.002]} ref={slot(rig.digits[i], "a")}>
          <FurMesh geometry={geo.finger1} fur={fur} shadow={false} />
          <group position={[0, -0.019, 0]} ref={slot(rig.digits[i], "b")}>
            <FurMesh geometry={geo.finger2} fur={fur} shadow={false} />
            <mesh geometry={geo.claw} material={mats.claw} position={[0, -0.016, -0.003]} />
          </group>
        </group>
      ))}
      <group position={[t * 0.026, -0.02, -0.006]} ref={slot(rig.thumb, "splay")}>
        <group ref={slot(rig.thumb, "a")}>
          <FurMesh geometry={geo.thumb1} fur={fur} shadow={false} />
          <group position={[0, -0.016, 0]} ref={slot(rig.thumb, "b")}>
            <FurMesh geometry={geo.thumb2} fur={fur} shadow={false} />
            <mesh geometry={geo.claw} material={mats.claw} position={[0, -0.014, -0.003]} />
          </group>
        </group>
      </group>
    </group>
  );
}

/**
 * Plush: the body (torso and arms) and paws, skinned to one skeleton. The
 * bones are moved by animate(); the meshes are bound in the skeleton's rest
 * pose (rig.ts), in which they were sculpted. Claws ride on the fingertips.
 */
function PlushBody({ geo, mats, fur, onSkeleton }: { geo: SaltyGeometry; mats: SaltyMaterials; fur: FurMaterials; onSkeleton: (s: Rig["skeleton"]) => void }) {
  const parts = useMemo(() => {
    const sk = createSkeleton();
    const { arms } = restPose(sk);
    const skeleton = new THREE.Skeleton(sk.bones);
    const meshes = geo.plush ? [geo.plush.body, ...geo.plush.paws] : [];
    for (const g of meshes) {
      const mesh = new THREE.SkinnedMesh(g, fur.base);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Posed away from the rest pose its bounds were computed in.
      mesh.frustumCulled = false;
      sk.root.add(mesh);
    }
    ARM_SIDES.forEach((_, arm) => {
      for (const k of [ARM_BONE.digitB(0), ARM_BONE.digitB(1), ARM_BONE.digitB(2), ARM_BONE.thumbB]) {
        const claw = new THREE.Mesh(geo.claw, mats.claw);
        claw.scale.setScalar(PAW_SCALE);
        claw.position.set(0, k === ARM_BONE.thumbB ? -0.014 : -0.016, -0.003).multiplyScalar(PAW_SCALE);
        sk.bones[boneOf(arm, k)].add(claw);
      }
    });
    return { sk, skeleton, restUpperQ: arms.map((a) => a.upperQ.clone()) };
  }, [geo, mats, fur]);
  useLayoutEffect(() => {
    onSkeleton({ bones: parts.sk.bones, restUpperQ: parts.restUpperQ });
    return () => {
      onSkeleton(null);
      parts.skeleton.dispose();
    };
  }, [onSkeleton, parts]);
  return <primitive object={parts.sk.root} />;
}

// ---------------------------------------------------------------- Salty

export function Salty(props: SaltyProps) {
  const { quality, headRef, onClick } = props;
  const camera = useThree((s) => s.camera);
  const fur = useFurMaterials(quality, props.furStyle);
  const geo = useSaltyGeometry(quality, props.furStyle);
  const mats = useSaltyMaterials(geo.layout);
  const root = useRef<THREE.Group>(null);
  const rig = useMemo(() => newRig(), []);
  const onSkeleton = useMemo(() => slot(rig, "skeleton"), [rig]);
  const portrait = useMemo(() => portraitPose(rig), [rig]);

  useLayoutEffect(() => onSaltyLayer(root.current), [quality, props.furStyle]);
  useFrame((_, dt) => {
    animate(rig, props, camera, dt);
    shareHead(headRef, rig, portrait);
  });

  const sides = [-1, 1];
  return (
    <group ref={root} position={SALTY_POSITION.toArray()} scale={SALTY_SCALE}>
      {/* Click him to hear his line again. */}
      <mesh
        geometry={geo.hit}
        material={mats.hidden}
        position={[0, 0.42, 0.05]}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => (document.body.style.cursor = "")}
      />
      <group ref={slot(rig, "torso")} matrixAutoUpdate={false}>
        <group ref={slot(rig, "chest")}>
          {/* Only the furry part (not under the jersey) casts shadows: the chest
              under the cloth would shadow the jersey from inside. */}
          {geo.body && (
            <>
              <FurMesh geometry={geo.body.skin} shellGeometry={geo.body.shells} fur={fur} shadow={false} />
              <mesh geometry={geo.body.shells} material={mats.shadowOnly} castShadow />
            </>
          )}
          <mesh geometry={geo.jersey} material={mats.jersey} castShadow receiveShadow />
        </group>
        <group ref={slot(rig, "neck")} position={NECK_PIVOT.toArray()}>
          <group ref={slot(rig, "head")} position={HEAD_OFFSET.toArray()} scale={HEAD_SCALE}>
            <FurMesh geometry={geo.head} fur={fur} morph={rig.morph} />
            <mesh geometry={geo.nose} material={mats.nose} castShadow />
            <mesh geometry={geo.mouth} material={mats.mouth} />
            {sides.map((s) => (
              <mesh key={s} geometry={geo.fang} material={mats.tooth} position={upperFang(s)} rotation={[Math.PI, 0, 0]} />
            ))}
            <group ref={slot(rig, "jaw")} position={HINGE}>
              <FurMesh geometry={geo.jaw} fur={fur} />
              <mesh ref={slot(rig, "tongue")} geometry={geo.tongue} material={mats.tongue} />
              {sides.map((s) => (
                <mesh key={s} geometry={geo.lowerFang} material={mats.tooth} position={lowerFang(s)} />
              ))}
            </group>
            {sides.map((s, i) => (
              <group key={s} position={[s * EYE.x, EYE.y, EYE.z]}>
                <group ref={slot(rig.eyes, i)}>
                  <mesh geometry={geo.sclera} material={mats.sclera} />
                  <mesh geometry={geo.iris} material={mats.iris} />
                  <mesh geometry={geo.cornea} material={mats.cornea} renderOrder={2} />
                </group>
                {/* Lids: almond-shaped, the outer corner a little higher. */}
                <group rotation={[0, s * 0.18, s * 0.16]}>
                  <mesh ref={slot(rig.upperLids, i)} geometry={geo.upperLid} material={mats.lid} />
                  <mesh ref={slot(rig.lowerLids, i)} geometry={geo.lowerLid} material={mats.lid} />
                </group>
              </group>
            ))}
            {/* Splash goggles, over his eyes like the student's. */}
            <mesh geometry={geo.goggles.lens} material={mats.lens} renderOrder={3} />
            <mesh geometry={geo.brow} material={mats.navy} castShadow />
            {geo.temples.map((t, i) => (
              <group key={i}>
                <mesh geometry={t.arm} material={mats.navy} castShadow />
                <mesh geometry={t.ratchet} material={mats.green} />
                <mesh geometry={t.tip} material={mats.green} castShadow />
              </group>
            ))}
            {sides.map((s, i) => (
              <group key={s} ref={slot(rig.ears, i)} position={[s * 0.049, 0.06, -0.03]} scale={1.15}>
                <FurMesh geometry={geo.ear} fur={fur} />
              </group>
            ))}
          </group>
        </group>
      </group>
      {geo.plush ? (
        <PlushBody geo={geo} mats={mats} fur={fur} onSkeleton={onSkeleton} />
      ) : (
        rig.arms.map((arm) => (
          <group key={arm.side}>
            <group ref={slot(arm, "upper")}>{geo.upper && <FurMesh geometry={geo.upper} fur={fur} />}</group>
            <group ref={slot(arm, "fore")}>{geo.fore && <FurMesh geometry={geo.fore} fur={fur} />}</group>
            <Paw side={arm.side} geo={geo} mats={mats} fur={fur} rig={arm.paw} />
          </group>
        ))
      )}
    </group>
  );
}
