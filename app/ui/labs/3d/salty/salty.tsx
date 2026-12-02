"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Gesture, Mood, Target } from "@/lib/labs/titration/guide";
import type { Quality } from "../quality";
import { FurMesh, furAttributes, useFurMaterials, type FurMaterials } from "./fur";
import { COLORS, EYE, HINGE, MORPHS, aroundHead, earGeometry, gogglesGeometry, headGeometry, jawGeometry, noseGeometry } from "./head";
import { JERSEY_BLUE, TORSO, VNECK, jerseyTextures, torsoRadius } from "./jersey";

// Salty, the Pacifica wolf: the student's lab partner in guided mode. He
// stands across the island from the student, paws resting on the service
// spine, in his Pacifica jersey and safety goggles. He's built in code (no
// model files): a sculpted, shell-furred head (head.ts, fur.tsx), a jersey
// torso (jersey.ts), and arms placed by two-bone IK, so he can point at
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
const HEAD_OFFSET = new THREE.Vector3(0, 0.068, 0.024);
const SHOULDER = { x: 0.182, y: 0.326, z: 0 };
const UPPER = 0.245;
const FORE = 0.23;

export type SaltyProps = {
  quality: Quality;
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
  headRef: React.RefObject<THREE.Object3D | null>;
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

type Digit = [number, number];
type PawPose = { index: Digit; fingers: Digit; thumb: [number, number, number] };
const POSES = {
  relaxed: { index: [0.45, 0.4], fingers: [0.5, 0.45], thumb: [0.45, 0.25, 0.2] },
  drape: { index: [0.85, 0.5], fingers: [0.95, 0.55], thumb: [0.3, 0.35, 0.25] },
  open: { index: [0.06, 0.04], fingers: [0.08, 0.05], thumb: [0.9, 0.05, 0] },
  fist: { index: [1.45, 1.6], fingers: [1.5, 1.6], thumb: [0.25, 0.85, 0.7] },
  point: { index: [0.02, 0.02], fingers: [1.5, 1.6], thumb: [0.3, 0.75, 0.55] },
  thumbs: { index: [1.45, 1.6], fingers: [1.5, 1.6], thumb: [1.5, 0, 0] },
  chin: { index: [1.0, 1.1], fingers: [1.15, 1.2], thumb: [0.4, 0.45, 0.3] },
  scratch: { index: [0.7, 0.8], fingers: [0.75, 0.85], thumb: [0.5, 0.3, 0.2] },
} satisfies Record<string, PawPose>;

type ArmGoal = { wrist: THREE.Vector3; fingers: THREE.Vector3; palm: THREE.Vector3; pole: THREE.Vector3; pose: PawPose };

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function restGoal(s: number): ArmGoal {
  return { wrist: v(s * 0.172, 0.136, 0.312), fingers: v(s * 0.08, -0.75, 0.66), palm: v(0, -0.9, -0.35), pole: v(s * 0.8, -0.3, -0.5), pose: POSES.drape };
}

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

/** Two-bone IK: the elbow, given shoulder, wrist target, bone lengths and the way the elbow should point. */
function solveElbow(shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, outWrist: THREE.Vector3, outElbow: THREE.Vector3) {
  const d = target.clone().sub(shoulder);
  const dist = THREE.MathUtils.clamp(d.length(), Math.abs(UPPER - FORE) + 0.01, UPPER + FORE - 0.002);
  const dir = d.normalize();
  outWrist.copy(shoulder).addScaledVector(dir, dist);
  const along = (UPPER * UPPER - FORE * FORE + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  outElbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(bend, h);
}

const tmpM = new THREE.Matrix4();
/** Rotation taking local −y to `down` (and local +z as near `front` as it can). */
function aimDown(q: THREE.Quaternion, down: THREE.Vector3, front: THREE.Vector3) {
  const y = down.clone().normalize().negate();
  const z = front.clone().addScaledVector(y, -front.dot(y));
  if (z.lengthSq() < 1e-8) z.set(0, 0, 1).addScaledVector(y, -y.z);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return q.setFromRotationMatrix(tmpM.makeBasis(x, y, z));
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

function useSaltyGeometry(quality: Quality) {
  const detail = quality === "high" ? 84 : quality === "medium" ? 68 : 52;
  return useMemo(() => {
    const white = COLORS.white;
    const gray = COLORS.gray;
    const head = headGeometry(detail);
    const jaw = jawGeometry(Math.round(detail * 0.55));
    const nose = noseGeometry();
    const ear = earGeometry();

    // Jersey torso: a lathe, front at u = 0.5.
    const torsoPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 48; i += 1) {
      const y = TORSO.y0 + ((TORSO.y1 - TORSO.y0) * i) / 48;
      torsoPts.push(new THREE.Vector2(torsoRadius(y), y));
    }
    const torso = new THREE.LatheGeometry(torsoPts, 128, Math.PI, Math.PI * 2);
    // White chest fur, seen through the V-neck.
    const chestPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i += 1) {
      const y = VNECK.pointY - 0.02 + ((TORSO.y1 + 0.004 - (VNECK.pointY - 0.02)) * i) / 12;
      chestPts.push(new THREE.Vector2(torsoRadius(y) - 0.0068, y));
    }
    const chest = furAttributes(new THREE.LatheGeometry(chestPts, 28, -0.62, 1.24), plain(white, 0.0075, v(0, -1, 0.2)));
    const neck = furAttributes(new THREE.CylinderGeometry(0.066, 0.082, 0.13, 48, 8, true), (p, n) => {
      const front = THREE.MathUtils.smoothstep(n.z, -0.35, 0.25);
      return { color: gray.clone().lerp(white, front), length: 0.011 + 0.006 * front, flow: lying(n, v(0, -1, 0.15), 0.9) };
    });
    const shoulder = furAttributes(new THREE.SphereGeometry(0.05, 32, 20), plain(gray, 0.008));
    const upper = limb(0.037, UPPER, (p, n) => ({ color: COLORS.cap.clone().lerp(gray, THREE.MathUtils.smoothstep(-p.y, 0, UPPER)), length: 0.008, flow: lying(n, v(0, -1, 0), 0.8) }));
    const fore = limb(0.032, FORE, (p, n) => ({ color: gray.clone().lerp(white, THREE.MathUtils.smoothstep(-p.y, FORE * 0.35, FORE)), length: 0.007, flow: lying(n, v(0, -1, 0), 0.8) }));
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
    const mouth = new THREE.SphereGeometry(1, 32, 16).scale(0.025, 0.009, 0.058).translate(0, -0.057, 0.07);
    const tongue = new THREE.SphereGeometry(1, 32, 16).scale(0.0195, 0.0062, 0.05).translate(0 - HINGE[0], -0.0615 - HINGE[1], 0.082 - HINGE[2]);
    const fang = new THREE.ConeGeometry(0.0026, 0.011, 10);
    const claw = new THREE.ConeGeometry(0.0034, 0.009, 10).rotateX(Math.PI).translate(0, -0.0045, 0);

    // Goggles: a wrap-around lens, a rubber frame along its edges, a strap round the head.
    const goggles = gogglesGeometry();
    const tube = (pts: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, r, 8, false);
    const frameTop = tube(goggles.top, 0.0034);
    const frameBottom = tube(goggles.bottom, 0.0034);
    const frameSides = [0, 1].map((i) => {
      const end = i === 0 ? 0 : goggles.top.length - 1;
      return tube([goggles.bottom[end], goggles.bottom[end].clone().lerp(goggles.top[end], 0.5).multiplyScalar(1.01), goggles.top[end]], 0.0045);
    });
    const strap = tube(aroundHead(EYE.y + 0.005, 0.03, 0.0065, goggles.ends, Math.PI * 2 - goggles.ends, 48), 0.0034);
    const hit = new THREE.CapsuleGeometry(0.2, 0.42, 4, 12);
    return { head, jaw, nose, ear, torso, chest, neck, shoulder, upper, fore, palm, finger1, finger2, thumb1, thumb2, sclera, iris, irisR, cornea, upperLid, lowerLid, mouth, tongue, fang, claw, strap, hit, goggles, frameTop, frameBottom, frameSides };
  }, [detail]);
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

function useSaltyMaterials() {
  const mats = useMemo(() => {
    const { map, bump } = jerseyTextures();
    return {
      jersey: new THREE.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 0.2, roughness: 0.62, sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffffff"), alphaTest: 0.5, side: THREE.DoubleSide }),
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
      rubber: new THREE.MeshPhysicalMaterial({ color: JERSEY_BLUE, roughness: 0.55, sheen: 0.3 }),
      strap: new THREE.MeshStandardMaterial({ color: "#1d2430", roughness: 0.8 }),
      hidden: new THREE.MeshBasicMaterial({ visible: false }),
    };
  }, []);
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => {
        const mm = m as THREE.MeshPhysicalMaterial;
        mm.map?.dispose();
        mm.bumpMap?.dispose();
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
  life: Life;
  tmp: { target: THREE.Vector3; local: THREE.Vector3; pivot: THREE.Vector3; shoulder: THREE.Vector3; wrist: THREE.Vector3; elbow: THREE.Vector3; e: THREE.Euler; eye: THREE.Vector3; point: THREE.Vector3 };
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
      target: new THREE.Vector3(),
      local: new THREE.Vector3(),
      pivot: new THREE.Vector3(),
      shoulder: new THREE.Vector3(),
      wrist: new THREE.Vector3(),
      elbow: new THREE.Vector3(),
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
    rig.chest.scale.set(TORSO.sx * (1 + breath * 0.004), 1 + breath * 0.003, TORSO.sz * (1 + breath * 0.012));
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
  for (const arm of rig.arms) {
    const s = arm.side;
    tmp.shoulder.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    if (rig.torso) tmp.shoulder.applyMatrix4(rig.torso.matrix);
    const goal = armGoal(gesture, s, sinceLine, point, tmp.shoulder);
    arm.wrist.lerp(goal.wrist, ka);
    arm.fingers.lerp(goal.fingers.normalize(), ka).normalize();
    arm.palm.lerp(goal.palm.normalize(), ka).normalize();
    arm.pole.lerp(goal.pole, ka);
    lerpPose(arm.pose, goal.pose, kp);
    solveElbow(tmp.shoulder, arm.wrist, arm.pole, tmp.wrist, tmp.elbow);
    const front = v(0, 0, 1);
    if (arm.upper) {
      arm.upper.position.copy(tmp.shoulder);
      aimDown(arm.upper.quaternion, tmp.elbow.clone().sub(tmp.shoulder), front);
    }
    if (arm.fore) {
      arm.fore.position.copy(tmp.elbow);
      aimDown(arm.fore.quaternion, tmp.wrist.clone().sub(tmp.elbow), front);
    }
    const paw = arm.paw.root;
    if (paw) {
      paw.position.copy(tmp.wrist);
      // Fingers carry on from the forearm a little, so the wrist never looks broken.
      const forearm = tmp.wrist.clone().sub(tmp.elbow).normalize();
      const fingers = forearm.multiplyScalar(0.3).addScaledVector(arm.fingers, 0.7).normalize();
      aimDown(paw.quaternion, fingers, arm.palm.clone().negate());
      posePaw(arm.paw, arm.pose, s);
    }
  }
}

/** Shows the head to the portrait camera. */
function shareHead(ref: React.RefObject<THREE.Object3D | null>, head: THREE.Object3D | null) {
  ref.current = head;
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
    <group ref={slot(rig, "root")}>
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

// ---------------------------------------------------------------- Salty

export function Salty(props: SaltyProps) {
  const { quality, headRef, onClick } = props;
  const camera = useThree((s) => s.camera);
  const fur = useFurMaterials(quality);
  const geo = useSaltyGeometry(quality);
  const mats = useSaltyMaterials();
  const root = useRef<THREE.Group>(null);
  const rig = useMemo(() => newRig(), []);

  useLayoutEffect(() => onSaltyLayer(root.current), [quality]);
  useFrame((_, dt) => {
    animate(rig, props, camera, dt);
    shareHead(headRef, rig.head);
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
        <group ref={slot(rig, "chest")} scale={[TORSO.sx, 1, TORSO.sz]}>
          <mesh geometry={geo.torso} material={mats.jersey} castShadow receiveShadow />
          <FurMesh geometry={geo.chest} fur={fur} shadow={false} />
        </group>
        {sides.map((s) => (
          <group key={s} position={[s * 0.172, 0.33, 0]}>
            <FurMesh geometry={geo.shoulder} fur={fur} />
          </group>
        ))}
        <group position={[0, 0.455, 0.01]} rotation={[0.12, 0, 0]}>
          <FurMesh geometry={geo.neck} fur={fur} />
        </group>
        <group ref={slot(rig, "neck")} position={NECK_PIVOT.toArray()}>
          <group ref={slot(rig, "head")} position={HEAD_OFFSET.toArray()}>
            <FurMesh geometry={geo.head} fur={fur} morph={rig.morph} />
            <mesh geometry={geo.nose} material={mats.nose} castShadow />
            <mesh geometry={geo.mouth} material={mats.mouth} />
            {sides.map((s) => (
              <mesh key={s} geometry={geo.fang} material={mats.tooth} position={[s * 0.0125, -0.0612, 0.124]} rotation={[Math.PI, 0, 0]} />
            ))}
            <group ref={slot(rig, "jaw")} position={HINGE}>
              <FurMesh geometry={geo.jaw} fur={fur} />
              <mesh ref={slot(rig, "tongue")} geometry={geo.tongue} material={mats.tongue} />
              {sides.map((s) => (
                <mesh key={s} geometry={geo.fang} material={mats.tooth} position={[s * 0.0115 - HINGE[0], -0.0558 - HINGE[1], 0.118 - HINGE[2]]} />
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
            {[geo.frameTop, geo.frameBottom, ...geo.frameSides].map((g, i) => (
              <mesh key={i} geometry={g} material={mats.rubber} castShadow />
            ))}
            <mesh geometry={geo.strap} material={mats.strap} castShadow />
            {sides.map((s, i) => (
              <group key={s} ref={slot(rig.ears, i)} position={[s * 0.047, 0.063, -0.03]}>
                <FurMesh geometry={geo.ear} fur={fur} />
              </group>
            ))}
          </group>
        </group>
      </group>
      {rig.arms.map((arm) => (
        <group key={arm.side}>
          <group ref={slot(arm, "upper")}>
            <FurMesh geometry={geo.upper} fur={fur} />
          </group>
          <group ref={slot(arm, "fore")}>
            <FurMesh geometry={geo.fore} fur={fur} />
          </group>
          <Paw side={arm.side} geo={geo} mats={mats} fur={fur} rig={arm.paw} />
        </group>
      ))}
    </group>
  );
}
