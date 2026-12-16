import * as THREE from "three";
import { furAttributes, furryPart } from "./fur-geometry";
import { COLORS } from "./head";
import { ellipsoid, meshSdf, mirrored, mix, roundCone, smax, smin, smoothstep, sphere, type Sdf } from "./sdf";

// Salty's build, after the mascot sheet: an athlete's torso (broad shoulders,
// a deep chest with pecs, lats that taper to the waist, heavy traps up to a
// thick neck), muscled arms (deltoid, biceps and triceps, a forearm that's
// thick below the elbow and narrows to the wrist), all sculpted as distance
// fields and furred. The jersey is a shell fitted over the torso: it follows
// the chest, hangs a little loose below it, and has real armholes, so the
// deltoids and arms come out through them.
//
// With plush fur, the torso and both arms are one skinned surface (and each
// paw another, blended into the forearm at the wrist): see skin.ts. Strand
// fur keeps separate rigid parts (shells can't be skinned).
//
// Torso space: y up from the waist (hidden below the bench), +z to the front.

/** Shoulder joints (where the upper arms pivot). */
export const SHOULDER = { x: 0.2, y: 0.332, z: -0.004 };
export const UPPER = 0.245;
export const FORE = 0.23;
/** The jersey, from the waist to the collar. */
export const JERSEY = { y0: -0.14, y1: 0.442 };
/** V-neck: the height of its point, and its half-width at the collar (meters). */
export const VNECK = { pointY: 0.33, half: 0.052 };
/** The jersey stands off the body by this much (cloth, and the fur under it). */
const CLOTH = 0.008;

/** The torso without the shoulder caps: what the jersey is fitted to. */
export function trunkSdf(): Sdf {
  const ribs = ellipsoid([0, 0.245, -0.008], [0.172, 0.165, 0.118]);
  const waist = ellipsoid([0, 0.03, -0.004], [0.138, 0.2, 0.098]);
  const pec = mirrored(ellipsoid([0.074, 0.292, 0.058], [0.08, 0.058, 0.064]));
  const lat = mirrored(ellipsoid([0.118, 0.2, -0.03], [0.068, 0.13, 0.08]));
  const trap = mirrored(roundCone([0, 0.425, -0.018], [0.165, 0.37, -0.012], 0.068, 0.05));
  const neck = roundCone([0, 0.4, -0.004], [0, 0.545, 0.03], 0.094, 0.084);
  return (x, y, z) => {
    let d = smin(ribs(x, y, z), waist(x, y, z), 0.08);
    d = smin(d, pec(x, y, z), 0.03);
    d = smin(d, lat(x, y, z), 0.05);
    d = smin(d, trap(x, y, z), 0.05);
    return smin(d, neck(x, y, z), 0.05);
  };
}

function bodySdf(): Sdf {
  const trunk = trunkSdf();
  // Round shoulder caps: the arms' deltoids sit over them.
  const cap = mirrored(sphere([SHOULDER.x - 0.016, SHOULDER.y - 0.004, SHOULDER.z], 0.064));
  return (x, y, z) => smin(trunk(x, y, z), cap(x, y, z), 0.05);
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A direction along the surface (the way fur lies). */
function lying(n: THREE.Vector3, d: THREE.Vector3, k: number) {
  const f = d.clone().addScaledVector(n, -d.dot(n));
  return f.lengthSq() < 1e-8 ? f : f.normalize().multiplyScalar(k);
}
const blend = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));

/** Where the jersey covers the body (so the fur there is kept short, under the cloth). */
function covered(p: THREE.Vector3) {
  const ax = Math.abs(p.x);
  const armhole = smoothstep(0.12, 0.145, ax) * smoothstep(0.175, 0.205, p.y);
  const vHalf = VNECK.half * smoothstep(VNECK.pointY, JERSEY.y1, p.y);
  const vee = p.z > 0 ? 1 - smoothstep(vHalf * 0.8, vHalf, ax) : 0;
  return (1 - smoothstep(JERSEY.y1 - 0.004, JERSEY.y1 + 0.012, p.y)) * (1 - armhole) * (1 - vee);
}

export function paintBody(p: THREE.Vector3, n: THREE.Vector3) {
  const ax = Math.abs(p.x);
  // White down the front of the throat and chest; gray elsewhere, darker over the back and shoulders.
  const front = smoothstep(0.15, 0.55, n.z) * (1 - smoothstep(0.07, 0.11, ax - 0.25 * Math.max(0, p.y - 0.4)));
  let color = blend(COLORS.gray, COLORS.white, front);
  color = blend(color, COLORS.cap, smoothstep(0.0, -0.4, n.z) * smoothstep(0.3, 0.42, p.y) * 0.7);
  // A thick ruff round the neck; short fur under the jersey.
  const ruff = smoothstep(0.43, 0.48, p.y);
  const length = mix(0, mix(0.01, 0.02, ruff), 1 - covered(p));
  return {
    color,
    length,
    flow: lying(n, v(Math.sign(p.x) * 0.25 * ruff, -1, 0.2), 0.9),
  };
}

export function bodyGeometry(detail: number) {
  const skin = furAttributes(meshSdf(bodySdf(), [0, 0.24, -0.01], 0.45, detail).geometry, paintBody);
  // No shells under the jersey.
  return { skin, shells: furryPart(skin) };
}

// ---------------------------------------------------------------- arms

// Each arm part hangs from its top joint (the origin) down −y; +z is the
// front of the arm (the IK turns it to face forward).

/** The deltoid: the cap of the shoulder, over the top of the upper arm. */
export const deltoidSdf = (): Sdf => ellipsoid([0.006, -0.03, 0], [0.068, 0.085, 0.066]);

/** The upper arm below the deltoid: shaft, biceps and triceps. */
export function upperShaftSdf(): Sdf {
  const shaft = roundCone([0, -0.03, 0], [0, -UPPER, 0], 0.05, 0.04);
  const biceps = ellipsoid([0, -0.125, 0.017], [0.047, 0.075, 0.045]);
  const triceps = ellipsoid([0, -0.1, -0.017], [0.046, 0.088, 0.044]);
  return (x, y, z) => smin(smin(shaft(x, y, z), biceps(x, y, z), 0.03), triceps(x, y, z), 0.03);
}

function upperArmSdf(): Sdf {
  const deltoid = deltoidSdf();
  const rest = upperShaftSdf();
  return (x, y, z) => smin(deltoid(x, y, z), rest(x, y, z), 0.04);
}

export function forearmSdf(): Sdf {
  const shaft = roundCone([0, -0.004, -0.004], [0, -FORE + 0.004, 0], 0.044, 0.031);
  // The thick of the forearm, just below the elbow and toward the thumb side.
  const muscle = ellipsoid([0, -0.068, 0.006], [0.052, 0.085, 0.046]);
  return (x, y, z) => smin(shaft(x, y, z), muscle(x, y, z), 0.04);
}

export function armGeometry(detail: number) {
  const gray = COLORS.gray;
  const upper = furAttributes(meshSdf(upperArmSdf(), [0, -0.11, 0], 0.25, detail).geometry, (p, n) => ({
    color: COLORS.cap.clone().lerp(gray, smoothstep(0.02, -0.09, p.y)),
    length: 0.0095,
    flow: lying(n, v(0, -1, 0), 0.8),
  }));
  const fore = furAttributes(meshSdf(forearmSdf(), [0, -0.1, 0], 0.25, detail).geometry, (p, n) => ({
    color: gray.clone().lerp(COLORS.white, smoothstep(-FORE * 0.5, -FORE, p.y)),
    // Fluffier toward the wrist, like cuffs over the paws.
    length: mix(0.009, 0.013, smoothstep(-FORE * 0.6, -FORE, p.y)),
    flow: lying(n, v(0, -1, 0), 0.8),
  }));
  return { upper, fore };
}

// ---------------------------------------------------------------- jersey

/**
 * The jersey: rings up the torso, each the trunk's outline (plus the cloth),
 * hanging straight-ish below the chest. u runs round each ring by arc length
 * (back center at 0, front center at 0.5), so lettering isn't stretched; v
 * runs up, linear in height.
 */
export function jerseyGeometry(under?: Sdf) {
  const trunk = trunkSdf();
  const ROWS = 72;
  const COLS = 160;
  const M = 360;
  const ys = Array.from({ length: ROWS + 1 }, (_, j) => JERSEY.y0 + ((JERSEY.y1 - JERSEY.y0) * j) / ROWS);
  const phi = (k: number) => Math.PI + (2 * Math.PI * k) / M;

  // Outline radius of the trunk along a horizontal ray.
  const outline = (y: number, a: number) => {
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    let lo = 0;
    let hi = 0.4;
    for (let s = 1; s <= 40; s += 1) {
      const t = (s / 40) * 0.4;
      if (trunk(dx * t, y, dz * t) > 0) {
        hi = t;
        lo = ((s - 1) / 40) * 0.4;
        break;
      }
    }
    for (let i = 0; i < 18; i += 1) {
      const mid = (lo + hi) / 2;
      if (trunk(dx * mid, y, dz * mid) > 0) hi = mid;
      else lo = mid;
    }
    return (lo + hi) / 2;
  };

  // The cloth hangs from the widest point above it (the pecs, the lats), as
  // cloth drapes off a chest, and falls part of the way (HANG_FALL) back
  // toward the body as it goes down, narrowing a little to the waist.
  const HANG_FALL = 0.6;
  const body = ys.map((y) => Array.from({ length: M + 1 }, (_, k) => outline(y, phi(k))));
  const widest = body.map((r) => [...r]);
  // Only from below the armpits (above that are the traps and shoulders).
  const DRAPE_FROM = 0.33;
  for (let j = ROWS - 1; j >= 0; j -= 1) {
    if (ys[j] >= DRAPE_FROM) continue;
    for (let k = 0; k <= M; k += 1) widest[j][k] = Math.max(body[j][k], widest[j + 1][k] * 0.997);
  }
  const draped = body.map((r, j) =>
    r.map((rr, k) => {
      const taper = mix(0.88, 1, smoothstep(JERSEY.y0, 0.26, ys[j]));
      return rr + HANG_FALL * Math.max(0, widest[j][k] * taper - rr);
    }),
  );
  // Smooth it like cloth: blurred up, down and round (so there are no creases
  // where the drape leaves the body, which show as bands in the light), then
  // kept clear of the body with a smooth max (no crease there either). The
  // blur also bridges the dip between the pecs.
  let field = draped;
  for (let pass = 0; pass < 6; pass += 1) {
    const f = field;
    const across = f.map((r) => r.map((_, k) => (r[(k - 1 + M) % M] + 2 * r[k] + r[(k + 1) % M]) / 4));
    field = across.map((r, j) => r.map((rr, k) => (across[Math.max(0, j - 1)][k] + 2 * rr + across[Math.min(ROWS, j + 1)][k]) / 4));
  }
  const rings = ys.map((y, j) => {
    const sm = field[j].map((rr, k) => smax(rr, body[j][k] + 0.001, 0.012));
    sm[M] = sm[0];
    // Soft folds in the hanging part.
    const fold = smoothstep(0.2, 0.02, y);
    return sm.map((rr, k) => rr + CLOTH + fold * 0.0035 * Math.sin(phi(k) * 9 + 0.6) * Math.sin(phi(k) * 2));
  });

  const positions = new Float32Array((ROWS + 1) * (COLS + 1) * 3);
  const uvs = new Float32Array((ROWS + 1) * (COLS + 1) * 2);
  let perimeter = 0;
  let sideU = 0.25;
  let collar = 0;
  rings.forEach((r, j) => {
    const pts = r.map((rr, k) => [Math.sin(phi(k)) * rr, Math.cos(phi(k)) * rr]);
    const cum = [0];
    for (let k = 1; k <= M; k += 1) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const total = cum[M];
    if (j === ROWS) collar = total;
    if (Math.abs(ys[j] - 0.2) < (JERSEY.y1 - JERSEY.y0) / ROWS / 2 + 1e-6 && perimeter === 0) perimeter = total;
    if (Math.abs(ys[j] - 0.3) < (JERSEY.y1 - JERSEY.y0) / ROWS / 2 + 1e-6) {
      // Where the side (widest point) is, in u: the armholes go there.
      let best = 0;
      for (let k = 0; k <= M / 2; k += 1) if (Math.abs(pts[k][0]) > Math.abs(pts[best][0])) best = k;
      sideU = cum[best] / total;
    }
    let k = 0;
    for (let i = 0; i <= COLS; i += 1) {
      const target = (i / COLS) * total;
      while (k < M - 1 && cum[k + 1] < target) k += 1;
      const t = (target - cum[k]) / (cum[k + 1] - cum[k] || 1);
      const o = (j * (COLS + 1) + i) * 3;
      positions[o] = mix(pts[k][0], pts[k + 1][0], t);
      positions[o + 1] = ys[j];
      positions[o + 2] = mix(pts[k][1], pts[k + 1][1], t);
      uvs.set([i / COLS, j / ROWS], (j * (COLS + 1) + i) * 2);
    }
  });
  // Armholes (u around, y up): by default where the old rigid arms came
  // through. Given the body underneath (plush), sized to clear everything that
  // reaches out through the cloth (shoulders, arms), with room for the trim.
  let armhole = { u: sideU, y: 0.31, hu: 0.068 / (perimeter || 1), hy: 0.122 };
  if (under) {
    const pts: [number, number][] = [];
    for (let j = 0; j <= ROWS; j += 1) {
      if (ys[j] > JERSEY.y1 - 0.012) continue;
      for (let i = 0; i <= COLS / 2; i += 1) {
        const o = (j * (COLS + 1) + i) * 3;
        if (Math.abs(positions[o]) < 0.09) continue;
        if (under(positions[o], positions[o + 1], positions[o + 2]) < -0.001) pts.push([i / COLS, ys[j]]);
      }
    }
    if (pts.length) {
      const u0 = Math.min(...pts.map((q) => q[0]));
      const u1 = Math.max(...pts.map((q) => q[0]));
      const y0 = Math.min(...pts.map((q) => q[1]));
      const y1 = Math.max(...pts.map((q) => q[1]));
      const c = { u: (u0 + u1) / 2, y: (y0 + y1) / 2 };
      let hu = Math.max((u1 - u0) / 2, 0.01);
      let hy = Math.max((y1 - y0) / 2, 0.02);
      // Grow the ellipse until it holds every point, then add the trim's width and a little room.
      const fit = Math.max(1, ...pts.map(([u, y]) => Math.hypot((u - c.u) / hu, (y - c.y) / hy)));
      hu = hu * fit + 0.02 / (perimeter || 1);
      hy = hy * fit + 0.02;
      armhole = { u: c.u, y: c.y, hu, hy };
    }
  }

  const index: number[] = [];
  for (let j = 0; j < ROWS; j += 1) {
    for (let i = 0; i < COLS; i += 1) {
      const a = j * (COLS + 1) + i;
      const b = a + 1;
      const c = a + COLS + 1;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, layout: { perimeter, sideU, collar, armhole } };
}
export type JerseyLayout = ReturnType<typeof jerseyGeometry>["layout"];
