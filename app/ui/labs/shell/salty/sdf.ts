import * as THREE from "three";

// Sculpting with signed distance functions: Salty's head, jaw, nose and ears
// are smooth blends of simple shapes (ellipsoids, rounded cones), turned into
// meshes by casting a ray from a point inside the shape in every direction
// and finding where it leaves the surface. Normals come from the distance
// field's gradient, so the surface shades smoothly with no seams.

/** Distance from a point to a surface: negative inside, positive outside. */
export type Sdf = (x: number, y: number, z: number) => number;
export type V3 = [number, number, number];

/** The length of a vector. Math.hypot does the same some ten times slower, and sculpting Salty asks for millions. */
export const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** Ellipsoid (a close approximation of the true distance, after Inigo Quilez). */
export function ellipsoid(c: V3, r: V3): Sdf {
  const [cx, cy, cz] = c;
  const [rx, ry, rz] = r;
  return (x, y, z) => {
    const px = x - cx;
    const py = y - cy;
    const pz = z - cz;
    const k0 = length3(px / rx, py / ry, pz / rz);
    const k1 = length3(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
    return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
}

/** A cone with rounded ends: radius ra at a, rb at b (Inigo Quilez). */
export function roundCone(a: V3, b: V3, ra: number, rb: number): Sdf {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const pax = x - a[0];
    const pay = y - a[1];
    const paz = z - a[2];
    const yy = pax * bax + pay * bay + paz * baz;
    const zz = yy - l2;
    const qx = pax * l2 - bax * yy;
    const qy = pay * l2 - bay * yy;
    const qz = paz * l2 - baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}

export const sphere = (c: V3, r: number): Sdf => (x, y, z) => length3(x - c[0], y - c[1], z - c[2]) - r;

/** Smooth union: blends within k of where the shapes meet. */
export function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Squashes a shape along each axis about a center (distances stay close enough for meshing). */
export function scaled(sdf: Sdf, c: V3, s: V3): Sdf {
  const m = Math.min(...s);
  return (x, y, z) => sdf(c[0] + (x - c[0]) / s[0], c[1] + (y - c[1]) / s[1], c[2] + (z - c[2]) / s[2]) * m;
}

/** Mirrors a shape across x = 0 (both sides of a face). */
export const mirrored = (sdf: Sdf): Sdf => (x, y, z) => sdf(Math.abs(x), y, z);

/** How much of a field's distance is sure to be free (blends and squashed shapes make it a little wrong). */
const SURE = 0.5;

/**
 * The first of `steps` equal steps out to `far` that is outside a shape, and
 * the step before it. `inside(t)` is how deep the ray is at t. Deep inside,
 * the surface is a way off, so the steps before it needn't be looked at.
 */
export function firstExit(inside: (t: number) => number, far: number, steps: number): [lo: number, hi: number] {
  for (let s = 1; s <= steps; ) {
    const t = (s / steps) * far;
    const depth = inside(t);
    if (depth < 0) return [((s - 1) / steps) * far, t];
    s += Math.max(1, Math.floor((depth * SURE * steps) / far));
  }
  return [0, far];
}

export type Surface = {
  geometry: THREE.BufferGeometry;
  /** Vertex positions and normals, for coloring and fur. */
  positions: Float32Array;
  normals: Float32Array;
  count: number;
};

/**
 * Meshes a shape that every ray from `origin` leaves exactly once (or, where
 * it doesn't, at its first exit). A cube projected onto a sphere gives an even
 * spread of directions with no pinched poles; `segments` per cube face.
 */
export function meshSdf(sdf: Sdf, origin: V3, maxRadius: number, segments: number): Surface {
  const n = segments;
  const perFace = (n + 1) * (n + 1);
  const count = perFace * 6;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const index: number[] = [];
  // Cube faces: normal axis, and two axes across the face.
  const faces: [V3, V3, V3][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const steps = 72;
  const e = 1e-4;
  let v = 0;
  faces.forEach(([nAxis, uAxis, vAxis], f) => {
    for (let j = 0; j <= n; j += 1) {
      for (let i = 0; i <= n; i += 1) {
        // Equal-angle spacing across the face keeps the cells even.
        const a = Math.tan(((i / n) * 2 - 1) * (Math.PI / 4));
        const b = Math.tan(((j / n) * 2 - 1) * (Math.PI / 4));
        let dx = nAxis[0] + uAxis[0] * a + vAxis[0] * b;
        let dy = nAxis[1] + uAxis[1] * a + vAxis[1] * b;
        let dz = nAxis[2] + uAxis[2] * a + vAxis[2] * b;
        const len = length3(dx, dy, dz);
        dx /= len;
        dy /= len;
        dz /= len;
        // March out to the first exit, then bisect.
        const inside = (t: number) => -sdf(origin[0] + dx * t, origin[1] + dy * t, origin[2] + dz * t);
        let [lo, hi] = firstExit(inside, maxRadius, steps);
        for (let k = 0; k < 22; k += 1) {
          const mid = (lo + hi) / 2;
          if (inside(mid) < 0) hi = mid;
          else lo = mid;
        }
        const t = (lo + hi) / 2;
        const px = origin[0] + dx * t;
        const py = origin[1] + dy * t;
        const pz = origin[2] + dz * t;
        positions.set([px, py, pz], v * 3);
        let gx = sdf(px + e, py, pz) - sdf(px - e, py, pz);
        let gy = sdf(px, py + e, pz) - sdf(px, py - e, pz);
        let gz = sdf(px, py, pz + e) - sdf(px, py, pz - e);
        const gl = length3(gx, gy, gz) || 1;
        gx /= gl;
        gy /= gl;
        gz /= gl;
        normals.set([gx, gy, gz], v * 3);
        v += 1;
      }
    }
    const base = f * perFace;
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const a = base + j * (n + 1) + i;
        const b = a + 1;
        const c = a + n + 1;
        const d = c + 1;
        index.push(a, b, d, a, d, c);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return { geometry, positions, normals, count };
}

/** Smooth 0…1 step (GLSL smoothstep). */
export function smoothstep(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
