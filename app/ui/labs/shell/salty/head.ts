import * as THREE from "three";
import { furAttributes } from "./fur-geometry";
import { ellipsoid, length3, meshSdf, mirrored, mix, roundCone, scaled, smax, smin, smoothstep, sphere, type Sdf, type V3 } from "./sdf";

// Salty's head, sculpted as a distance field (sdf.ts) in head space: meters,
// origin at the middle of the skull, +z out along the muzzle, +y up. The
// markings follow a Siberian husky: gray cap with a stripe down the bridge of
// the nose, white mask around the eyes, white cheeks, muzzle and throat, and
// dark brow marks.

export const EYE = { x: 0.0375, y: 0.013, z: 0.072, r: 0.0165 };
/** Where the lower jaw hinges. */
export const HINGE: V3 = [0, -0.045, -0.012];
/**
 * The muzzle is sculpted at a base size, then enlarged as a unit about its
 * root (MUZZLE), mascot style: everything on it (nose, mouth, jaw, teeth,
 * tongue) goes through mz() so it all stays together.
 */
const MUZZLE = { base: [0, -0.03, 0.035] as V3, scale: [1.1, 1.07, 1.13] as V3 };
/** A point on the base-size muzzle, moved to where it is on Salty's. */
export function mz(p: V3): V3 {
  const { base: b, scale: k } = MUZZLE;
  return [b[0] + (p[0] - b[0]) * k[0], b[1] + (p[1] - b[1]) * k[1], b[2] + (p[2] - b[2]) * k[2]];
}
/** The muzzle's own size, for parts sized in base units. */
export const MUZZLE_SCALE = MUZZLE.scale;
/** A muzzle-shaped distance field, enlarged like the rest of the muzzle. */
const onMuzzle = (sdf: Sdf) => scaled(sdf, MUZZLE.base, MUZZLE.scale);
/** Back to base-size muzzle coordinates (for painting by the base sizes). */
const baseZ = (z: number) => MUZZLE.base[2] + (z - MUZZLE.base[2]) / MUZZLE.scale[2];

/** The mouth line (top of the lower jaw, bottom of the upper), before and after enlarging. */
const MOUTH_Y0 = -0.0585;
const MOUTH_Y = mz([0, MOUTH_Y0, 0.1])[1];

export const COLORS = {
  white: new THREE.Color("#e9e7e1"),
  cream: new THREE.Color("#ddd8cd"),
  gray: new THREE.Color("#868c95"),
  cap: new THREE.Color("#5f656e"),
  dark: new THREE.Color("#33373d"),
  black: new THREE.Color("#141416"),
  palate: new THREE.Color("#5c2b30"),
  innerEar: new THREE.Color("#b99a99"),
};

const tmpColor = new THREE.Color();
const blend = (a: THREE.Color, b: THREE.Color, t: number) => tmpColor.copy(a).lerp(b, Math.min(1, Math.max(0, t))).clone();

/** Projects a direction onto the surface (removes the part along the normal) and scales it. */
function along(n: THREE.Vector3, x: number, y: number, z: number, strength: number) {
  const f = new THREE.Vector3(x, y, z);
  f.addScaledVector(n, -f.dot(n));
  const l = f.length();
  return l < 1e-6 ? f.set(0, 0, 0) : f.multiplyScalar(strength / l);
}

const gauss = (d2: number, r: number) => Math.exp(-d2 / (r * r));

// ---------------------------------------------------------------- head

function headSdf(): Sdf {
  const cranium = ellipsoid([0, 0.012, -0.008], [0.077, 0.073, 0.088]);
  // The muzzle: a tapering, slightly narrow cone, its underside cut flat at the mouth line.
  const muzzleCone = scaled(roundCone([0, -0.012, 0.045], [0, -0.03, 0.158], 0.047, 0.025), [0, -0.02, 0.1], [0.98, 0.92, 1]);
  const muzzle = onMuzzle((x, y, z) => smax(muzzleCone(x, y, z), MOUTH_Y0 - y, 0.006));
  const cheek = mirrored(ellipsoid([0.056, -0.03, 0.018], [0.045, 0.046, 0.054]));
  // Ruffs: thick fur flaring out and down below the cheeks, mascot style.
  const ruff = mirrored(ellipsoid([0.078, -0.05, -0.004], [0.04, 0.042, 0.046]));
  const brow = mirrored(ellipsoid([0.034, 0.029, 0.063], [0.03, 0.019, 0.026]));
  const throat = ellipsoid([0, -0.058, -0.03], [0.058, 0.05, 0.062]);
  const socket = mirrored(sphere([EYE.x, EYE.y, EYE.z], EYE.r + 0.0022));
  return (x, y, z) => {
    let d = smin(cranium(x, y, z), muzzle(x, y, z), 0.045);
    d = smin(d, cheek(x, y, z), 0.035);
    d = smin(d, ruff(x, y, z), 0.03);
    d = smin(d, brow(x, y, z), 0.03);
    d = smin(d, throat(x, y, z), 0.04);
    return smax(d, -socket(x, y, z), 0.007);
  };
}

/** How the head is marked and how its fur lies, at a point with outward normal n. */
function paintHead(p: THREE.Vector3, n: THREE.Vector3) {
  const ax = Math.abs(p.x);
  const { x, y, z } = p;
  /** z on the base-size muzzle (the thresholds below are in its units). */
  const zm = baseZ(z);
  const sx = Math.sign(x) || 1;
  // White mask: around the eyes, the cheeks, muzzle, chin and throat.
  const eyeMask = 1 - smoothstep(0.75, 1.05, Math.hypot((ax - 0.04) / 0.034, (y - 0.016) / 0.03));
  const lowerFace = 1 - smoothstep(-0.03, -0.008, y - 0.25 * Math.max(0, z));
  const muzzleSide = smoothstep(0.05, 0.075, z) * (1 - smoothstep(0.005, 0.03, y));
  let white = Math.max(eyeMask * smoothstep(0.02, 0.05, z), lowerFace * smoothstep(-0.07, -0.02, z + 0.4 * (-y - 0.02)), muzzleSide);
  // The back of the head and behind the eyes stay gray.
  white *= smoothstep(-0.06, -0.02, z - 0.6 * Math.max(0, -y - 0.03));
  // Gray stripe down the bridge of the nose, wide at the forehead.
  const stripeW = mix(0.026, 0.007, smoothstep(0.04, 0.15, zm));
  const stripe = (1 - smoothstep(stripeW * 0.75, stripeW * 1.2, ax)) * smoothstep(0.0, 0.25, n.y) * (1 - smoothstep(0.148, 0.16, zm)) * smoothstep(-0.01, 0.01, y + 0.012 - 0.1 * (z - 0.05));
  white *= 1 - stripe;
  let color = blend(COLORS.gray, COLORS.white, white);
  // Darker cap on top and down the back.
  const cap = smoothstep(0.03, 0.07, y - 0.3 * Math.max(0, z)) * (1 - white);
  color = blend(color, COLORS.cap, cap * 0.8);
  // Dark brow marks over each eye, angled up toward the middle.
  const bx = ax - 0.036;
  const by = y - 0.041 - 0.16 * (0.036 - ax);
  const brow = 1 - smoothstep(0.7, 1.0, Math.hypot(bx / 0.016, by / 0.0048));
  color = blend(color, COLORS.dark, brow * smoothstep(0.05, 0.07, z) * 0.95);
  // Black eye rims, lips and the inside of the mouth: bare.
  const toEye = length3(ax - EYE.x, y - EYE.y, z - EYE.z);
  const rim = 1 - smoothstep(EYE.r + 0.0026, EYE.r + 0.0045, toEye);
  // Only along the muzzle (the cheeks hang lower, but aren't mouth).
  const mouthBand = (1 - smoothstep(0.03, 0.04, ax)) * smoothstep(0.045, 0.065, z);
  const lip = (1 - smoothstep(MOUTH_Y + 0.003, MOUTH_Y + 0.006, y)) * mouthBand * (1 - smoothstep(-0.55, -0.35, n.y));
  const palate = smoothstep(-0.55, -0.8, n.y) * (1 - smoothstep(MOUTH_Y + 0.002, MOUTH_Y + 0.005, y)) * mouthBand;
  color = blend(color, COLORS.black, Math.max(rim, lip));
  color = blend(color, COLORS.palate, palate);
  const bare = Math.max(rim, lip, palate);

  // Fur: longest on the cheek ruffs and throat, short on the muzzle and round the eyes.
  let length = 0.0085;
  length = mix(length, 0.0035, smoothstep(0.06, 0.11, zm) * (1 - smoothstep(-0.02, -0.04, y)));
  length = mix(length, 0.0022, smoothstep(0.13, 0.165, zm));
  length = mix(length, 0.017, smoothstep(0.05, 0.085, ax) * (1 - smoothstep(-0.005, 0.02, y)) * (1 - smoothstep(0.04, 0.08, z)));
  length = mix(length, 0.013, smoothstep(-0.06, -0.09, y));
  length = mix(length, 0.024, smoothstep(0.075, 0.1, ax) * (1 - smoothstep(0.03, 0.06, z)));
  length = mix(length, 0.003, 1 - smoothstep(EYE.r + 0.004, EYE.r + 0.012, toEye));
  length *= 1 - bare;
  // The way it lies: back from the nose, up and back over the forehead, out and down on the cheeks.
  const cheekK = smoothstep(0.04, 0.07, ax) * (1 - smoothstep(0.0, 0.03, y));
  const flow = along(n, sx * 0.9 * cheekK, mix(0.25, -0.7, cheekK) - 0.3 * smoothstep(-0.04, -0.08, y), -1, 0.85);
  return { color, length, flow };
}

/** Expression shapes: brows up, inner brows up (worry), brows down (focus), smile. */
export const MORPHS = ["brow", "inner", "furrow", "smile"] as const;
export type MorphName = (typeof MORPHS)[number];

function headMorphs(positions: Float32Array, count: number) {
  const out: Record<MorphName, Float32Array> = {
    brow: new Float32Array(count * 3),
    inner: new Float32Array(count * 3),
    furrow: new Float32Array(count * 3),
    smile: new Float32Array(count * 3),
  };
  for (let i = 0; i < count; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const ax = Math.abs(x);
    const sx = Math.sign(x) || 1;
    const front = smoothstep(0.04, 0.07, z);
    const dBrow = (ax - 0.036) ** 2 + (y - 0.042) ** 2 + (z - 0.074) ** 2;
    const dInner = (ax - 0.02) ** 2 + (y - 0.04) ** 2 + (z - 0.082) ** 2;
    const dCorner = (ax - 0.04) ** 2 + (y - MOUTH_Y) ** 2 + (z - 0.06) ** 2;
    const dCheek = (ax - 0.05) ** 2 + (y + 0.028) ** 2 + (z - 0.05) ** 2;
    const above = smoothstep(EYE.y + 0.006, EYE.y + 0.02, y);
    const b = gauss(dBrow, 0.022) * front * above;
    out.brow.set([0, 0.0065 * b, 0.001 * b], i * 3);
    const n = gauss(dInner, 0.015) * front * above;
    out.inner.set([sx * 0.0012 * n, 0.0065 * n, 0], i * 3);
    const f = gauss(dInner, 0.018) * front * above;
    out.furrow.set([-sx * 0.0025 * f, -0.0045 * f, 0.0018 * f], i * 3);
    const c = gauss(dCorner, 0.022);
    const k = gauss(dCheek, 0.026);
    out.smile.set([sx * 0.0025 * c, 0.0045 * c + 0.0025 * k, -0.0065 * c], i * 3);
  }
  return out;
}

export function headGeometry(detail: number) {
  const surface = meshSdf(headSdf(), [0, -0.005, 0.03], 0.25, detail);
  const g = furAttributes(surface.geometry, paintHead);
  const morphs = headMorphs(surface.positions, surface.count);
  g.morphAttributes.position = MORPHS.map((name) => new THREE.BufferAttribute(morphs[name], 3));
  g.morphTargetsRelative = true;
  return g;
}

// ---------------------------------------------------------------- lower jaw

function jawSdf(): Sdf {
  const cone = scaled(roundCone([0, -0.071, 0.035], [0, -0.068, 0.136], 0.03, 0.0155), [0, -0.07, 0.08], [0.93, 1, 1]);
  return onMuzzle((x, y, z) => smax(cone(x, y, z), y - MOUTH_Y0, 0.005));
}

function paintJaw(p: THREE.Vector3, n: THREE.Vector3) {
  const top = smoothstep(0.55, 0.8, n.y) * smoothstep(MOUTH_Y - 0.006, MOUTH_Y - 0.002, p.y);
  const lip = (1 - top) * smoothstep(MOUTH_Y - 0.0075, MOUTH_Y - 0.004, p.y);
  let color = blend(COLORS.white, COLORS.cream, smoothstep(-0.07, -0.095, p.y) * 0.5);
  color = blend(color, COLORS.black, lip);
  color = blend(color, COLORS.palate, top);
  const length = 0.0055 * (1 - Math.max(top, lip)) * mix(1, 0.6, smoothstep(0.09, 0.14, baseZ(p.z)));
  return { color, length, flow: along(n, 0, -0.4, -1, 0.8) };
}

export function jawGeometry(detail: number) {
  const surface = meshSdf(jawSdf(), mz([0, -0.07, 0.08]), 0.14, detail);
  const g = furAttributes(surface.geometry, paintJaw);
  // Jaw space: origin at the hinge.
  g.translate(-HINGE[0], -HINGE[1], -HINGE[2]);
  return g;
}

// ---------------------------------------------------------------- nose

/** The nose, sculpted at base size about NOSE_BASE, then moved and enlarged with the muzzle. */
const NOSE_BASE: V3 = [0, -0.021, 0.176];
export const NOSE_CENTER: V3 = mz(NOSE_BASE);

function noseSdf(): Sdf {
  const [cx, cy, cz] = NOSE_BASE;
  const body = ellipsoid([cx, cy, cz], [0.0172, 0.0122, 0.0128]);
  const top = ellipsoid([cx, cy + 0.004, cz - 0.004], [0.0155, 0.009, 0.013]);
  // Comma-shaped slits at the sides of the nose, not round holes.
  const nostril = mirrored(ellipsoid([0.0085, cy - 0.0035, cz + 0.0118], [0.0028, 0.0016, 0.0032]));
  const groove = ellipsoid([0, cy - 0.01, cz + 0.0105], [0.0009, 0.006, 0.003]);
  return (x, y, z) => {
    let d = smin(body(x, y, z), top(x, y, z), 0.006);
    d = smax(d, -nostril(x, y, z), 0.0025);
    return smax(d, -groove(x, y, z), 0.0015);
  };
}

export function noseGeometry() {
  const g = meshSdf(noseSdf(), NOSE_BASE, 0.04, 28).geometry;
  const k = MUZZLE.scale[0];
  return g.translate(-NOSE_BASE[0], -NOSE_BASE[1], -NOSE_BASE[2]).scale(k, k, k).translate(...NOSE_CENTER);
}

// ---------------------------------------------------------------- ears

function earSdf(): Sdf {
  const cone = scaled(roundCone([0, 0.004, 0], [0, 0.07, -0.008], 0.028, 0.0032), [0, 0.03, 0], [1, 1, 0.45]);
  const hollow = ellipsoid([0, 0.03, 0.0125], [0.0165, 0.032, 0.0085]);
  return (x, y, z) => smax(cone(x, y, z), -hollow(x, y, z), 0.004);
}

function paintEar(p: THREE.Vector3, n: THREE.Vector3) {
  // Front (the hollow): pinkish skin, with long white fur along its edges.
  const front = smoothstep(0.1, 0.5, n.z) * smoothstep(-0.004, 0.002, p.z);
  const edge = smoothstep(0.007, 0.016, Math.abs(p.x) + 0.12 * p.y);
  const inner = front * (1 - edge);
  let color = blend(COLORS.cap, COLORS.dark, smoothstep(0.035, 0.07, p.y));
  color = blend(color, COLORS.white, front * edge);
  // Inside: pink skin deep in, filled with white fur toward the opening.
  color = blend(color, blend(COLORS.innerEar, COLORS.white, smoothstep(0.004, 0.02, p.z) * 0.85 + 0.15), inner);
  const length = mix(0.0035, mix(0.008, 0.014, edge) * (1 - smoothstep(0.055, 0.07, p.y) * 0.6), front);
  const flow = along(n, Math.sign(p.x) * 0.4, 1, 0, 0.7);
  return { color, length: length * (1 - inner * 0.4), flow };
}

export function earGeometry() {
  const surface = meshSdf(earSdf(), [0, 0.022, -0.004], 0.1, 30);
  return furAttributes(surface.geometry, paintEar);
}

// ---------------------------------------------------------------- strap path

/** Points on a loop round the head at the goggles' height, lifted off the surface by `lift`. */
export function aroundHead(y: number, tilt: number, lift: number, from: number, to: number, steps: number) {
  const sdf = headSdf();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = from + ((to - from) * i) / steps;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const yy = y + tilt * (1 - Math.cos(a)) * 0.5;
    let lo = 0;
    let hi = 0.2;
    for (let k = 0; k < 30; k += 1) {
      const mid = (lo + hi) / 2;
      if (sdf(dir.x * mid, yy, dir.z * mid) > 0) hi = mid;
      else lo = mid;
    }
    pts.push(new THREE.Vector3(dir.x * (hi + lift), yy, dir.z * (hi + lift)));
  }
  return pts;
}

// ---------------------------------------------------------------- goggles

/** How far a level ray from the head's axis, at height y and angle a (0 = straight ahead), travels to the surface. */
function surfaceAt(sdf: Sdf, a: number, y: number) {
  const dx = Math.sin(a);
  const dz = Math.cos(a);
  let lo = 0;
  let hi = 0.25;
  for (let s = 1; s <= 50; s += 1) {
    const t = (s / 50) * 0.25;
    if (sdf(dx * t, y, dz * t) > 0) {
      hi = t;
      lo = ((s - 1) / 50) * 0.25;
      break;
    }
  }
  for (let k = 0; k < 18; k += 1) {
    const mid = (lo + hi) / 2;
    if (sdf(dx * mid, y, dz * mid) > 0) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Splash goggles fitted to his face: one clear wrap-around lens standing off
 * the fur, notched over the bridge of the nose, edged top and bottom. Returns
 * the lens and the paths of its top and bottom edges (for the rubber frame).
 */
export function gogglesGeometry() {
  const sdf = headSdf();
  const A = 1.18;
  const nA = 64;
  const nV = 10;
  const top = (a: number) => EYE.y + 0.031 - 0.006 * a * a;
  const bottom = (a: number) => EYE.y - 0.021 + 0.024 * Math.exp(-((a / 0.26) ** 2)) + 0.006 * a * a;
  const angles = Array.from({ length: nA + 1 }, (_, i) => -A + (2 * A * i) / nA);
  // Stand-off: the farthest the face reaches from just under the lens to
  // above the top edge (the brows lift with his expressions), plus room for
  // the fur, which is longest over the brows and the bridge of the muzzle,
  // then smoothed.
  const raw = angles.map((a) => {
    let r = 0;
    for (let k = 0; k <= 10; k += 1) r = Math.max(r, surfaceAt(sdf, a, mix(bottom(a) - 0.004, top(a) + 0.014, k / 10)));
    return r + 0.015 + 0.004 * Math.exp(-((a / 0.5) ** 2));
  });
  const radius = raw.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - 4); j <= Math.min(nA, i + 4); j += 1) {
      sum += raw[j];
      n += 1;
    }
    return Math.max(raw[i], sum / n);
  });
  const positions: number[] = [];
  const index: number[] = [];
  angles.forEach((a, i) => {
    for (let k = 0; k <= nV; k += 1) {
      const y = mix(bottom(a), top(a), k / nV);
      // A slight outward bow, top to bottom, like a molded lens.
      const r = radius[i] + 0.003 * Math.sin((k / nV) * Math.PI);
      positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
    }
  });
  for (let i = 0; i < nA; i += 1) {
    for (let k = 0; k < nV; k += 1) {
      const p = i * (nV + 1) + k;
      const q = p + nV + 1;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const lens = new THREE.BufferGeometry();
  lens.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  lens.setIndex(index);
  lens.computeVertexNormals();
  const edge = (f: (a: number) => number) => angles.map((a, i) => new THREE.Vector3(Math.sin(a) * radius[i], f(a), Math.cos(a) * radius[i]));
  return { lens, top: edge(top), bottom: edge(bottom), ends: A };
}
