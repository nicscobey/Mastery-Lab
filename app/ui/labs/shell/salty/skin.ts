import * as THREE from "three";
import { length3, type V3 } from "./sdf";

// Skinned, sculpted parts. A part made of several bones (Salty's torso and
// arms, or a paw and its fingers) is sculpted as one distance field in its
// rest pose, meshed as one surface, and each vertex is weighted to the bones
// whose pieces it lies on. So where pieces meet (shoulder, elbow, wrist,
// knuckles) the surface is continuous and bends smoothly instead of two
// separate shapes crossing at a seam.
//
// The mesher is "surface nets": the field is sampled on a grid (only near
// the surface: a coarse pass finds where that is), one vertex goes in each
// grid cell the surface passes through, and neighboring cells' vertices are
// joined into quads. Unlike casting rays from a center (sdf.ts's meshSdf),
// it handles any shape: arms, fingers, gaps between them.

/**
 * A distance field that also says how far the point is from each bone's
 * pieces (`perBone`, filled in; Infinity for bones that are far away).
 */
export type BonedSdf = (x: number, y: number, z: number, perBone: Float64Array | null) => number;

/** Meshes the zero surface of `f` inside the box [min, max] with grid cells of size h. */
export function surfaceNets(f: (x: number, y: number, z: number) => number, min: V3, max: V3, h: number) {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1;
  const ny = Math.ceil((max[1] - min[1]) / h) + 1;
  const nz = Math.ceil((max[2] - min[2]) / h) + 1;
  // NaN: not worked out yet.
  const values = new Float64Array(nx * ny * nz).fill(NaN);
  const key = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const at = (i: number, j: number, k: number) => {
    const kk = key(i, j, k);
    let v = values[kk];
    if (v !== v) values[kk] = v = f(min[0] + i * h, min[1] + j * h, min[2] + k * h);
    return v;
  };

  // Coarse pass: blocks of B×B×B cells, kept if the surface may pass through.
  const B = 4;
  const reach = Math.sqrt(3) * (B * h) * 0.5 * 1.5 + h;
  const cells = new Map<number, number>();
  const positions: number[] = [];
  const corner = new Float64Array(8);
  for (let bk = 0; bk < nz - 1; bk += B) {
    for (let bj = 0; bj < ny - 1; bj += B) {
      for (let bi = 0; bi < nx - 1; bi += B) {
        const c = f(min[0] + (bi + B / 2) * h, min[1] + (bj + B / 2) * h, min[2] + (bk + B / 2) * h);
        if (Math.abs(c) > reach) continue;
        for (let k = bk; k < Math.min(bk + B, nz - 1); k += 1) {
          for (let j = bj; j < Math.min(bj + B, ny - 1); j += 1) {
            for (let i = bi; i < Math.min(bi + B, nx - 1); i += 1) {
              let mask = 0;
              for (let n = 0; n < 8; n += 1) {
                corner[n] = at(i + (n & 1), j + ((n >> 1) & 1), k + ((n >> 2) & 1));
                if (corner[n] < 0) mask |= 1 << n;
              }
              if (mask === 0 || mask === 255) continue;
              // The vertex: the average of where the surface crosses the cell's edges.
              let sx = 0;
              let sy = 0;
              let sz = 0;
              let count = 0;
              for (let n = 0; n < 8; n += 1) {
                for (const axis of [1, 2, 4]) {
                  if (n & axis) continue;
                  const m = n | axis;
                  const a = corner[n];
                  const b = corner[m];
                  if (a < 0 === b < 0) continue;
                  const t = a / (a - b);
                  sx += (n & 1) + (axis === 1 ? t : 0);
                  sy += ((n >> 1) & 1) + (axis === 2 ? t : 0);
                  sz += ((n >> 2) & 1) + (axis === 4 ? t : 0);
                  count += 1;
                }
              }
              cells.set(key(i, j, k), positions.length / 3);
              positions.push(min[0] + (i + sx / count) * h, min[1] + (j + sy / count) * h, min[2] + (k + sz / count) * h);
            }
          }
        }
      }
    }
  }

  // Faces: each grid edge the surface crosses joins the four cells round it.
  const index: number[] = [];
  const quad = (a: number | undefined, b: number | undefined, c: number | undefined, d: number | undefined, flip: boolean) => {
    if (a === undefined || b === undefined || c === undefined || d === undefined) return;
    if (flip) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  };
  for (const [kk] of cells) {
    const i = kk % nx;
    const j = Math.floor(kk / nx) % ny;
    const k = Math.floor(kk / (nx * ny));
    const inside = at(i, j, k) < 0;
    if (j > 0 && k > 0 && inside !== at(i + 1, j, k) < 0) {
      quad(cells.get(key(i, j, k)), cells.get(key(i, j - 1, k)), cells.get(key(i, j - 1, k - 1)), cells.get(key(i, j, k - 1)), inside);
    }
    if (i > 0 && k > 0 && inside !== at(i, j + 1, k) < 0) {
      quad(cells.get(key(i, j, k)), cells.get(key(i, j, k - 1)), cells.get(key(i - 1, j, k - 1)), cells.get(key(i - 1, j, k)), inside);
    }
    if (i > 0 && j > 0 && inside !== at(i, j, k + 1) < 0) {
      quad(cells.get(key(i, j, k)), cells.get(key(i - 1, j, k)), cells.get(key(i - 1, j - 1, k)), cells.get(key(i, j - 1, k)), inside);
    }
  }
  return { positions: new Float32Array(positions), index };
}

/** Normals from the field's gradient (smooth, no facets), by the tetrahedron method. */
function gradientNormals(f: (x: number, y: number, z: number) => number, positions: Float32Array, h: number) {
  const normals = new Float32Array(positions.length);
  const e = h * 0.5;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    const a = f(x + e, y - e, z - e);
    const b = f(x - e, y - e, z + e);
    const c = f(x - e, y + e, z - e);
    const d = f(x + e, y + e, z + e);
    const nx = a - b - c + d;
    const ny = -a - b + c + d;
    const nz = -a + b - c + d;
    const l = length3(nx, ny, nz) || 1;
    normals[i] = nx / l;
    normals[i + 1] = ny / l;
    normals[i + 2] = nz / l;
  }
  return normals;
}

/**
 * Meshes a boned field and weights each vertex to up to four bones: the
 * nearer a bone's pieces, the more it moves the vertex (softly, over
 * `softness[bone]` meters, so joints bend smoothly).
 */
export function skinnedSdfGeometry(sdf: BonedSdf, bones: number, softness: number[], min: V3, max: V3, h: number) {
  const plain = (x: number, y: number, z: number) => sdf(x, y, z, null);
  const { positions, index } = surfaceNets(plain, min, max, h);
  const normals = gradientNormals(plain, positions, h);
  const count = positions.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const dist = new Float64Array(bones);
  const w = new Float64Array(bones);
  for (let v = 0; v < count; v += 1) {
    dist.fill(Infinity);
    sdf(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2], dist);
    let nearest = Infinity;
    for (let b = 0; b < bones; b += 1) nearest = Math.min(nearest, dist[b]);
    for (let b = 0; b < bones; b += 1) w[b] = Number.isFinite(dist[b]) ? Math.exp(-(dist[b] - nearest) / softness[b]) : 0;
    // The four strongest.
    let total = 0;
    for (let slot = 0; slot < 4; slot += 1) {
      let best = -1;
      for (let b = 0; b < bones; b += 1) if (w[b] > 0.01 && (best < 0 || w[b] > w[best])) best = b;
      if (best < 0) break;
      skinIndex[v * 4 + slot] = best;
      skinWeight[v * 4 + slot] = w[best];
      total += w[best];
      w[best] = 0;
    }
    for (let slot = 0; slot < 4; slot += 1) skinWeight[v * 4 + slot] /= total || 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** A rest transform, inverted, as a fast point mapper (root space → the bone's own space). */
export function toBone(rest: THREE.Matrix4) {
  const e = rest.clone().invert().elements;
  return (x: number, y: number, z: number, out: [number, number, number]) => {
    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    return out;
  };
}
