import * as THREE from "three";

// The goggles' shapes (plain math, no React: model.tsx draws them; the hand-fit test measures against them).

/**
 * A bar with a rectangular cross-section along a path: at each point it
 * spans `side` (±w/2, across the path, level) and `up` (0 … h).
 */
function bar(points: THREE.Vector3[], w: number, h: number) {
  const positions: number[] = [];
  const index: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  points.forEach((p, i) => {
    const t = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
    const side = new THREE.Vector3().crossVectors(t, up).normalize().multiplyScalar(w / 2);
    // Corners: bottom-out, top-out, top-in, bottom-in.
    for (const [sx, sy] of [[1, 0], [1, 1], [-1, 1], [-1, 0]]) {
      const c = p.clone().addScaledVector(side, sx).addScaledVector(up, sy * h);
      positions.push(c.x, c.y, c.z);
    }
  });
  for (let i = 0; i < points.length - 1; i += 1) {
    for (let k = 0; k < 4; k += 1) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      index.push(a, a + 4, b, b, a + 4, b + 4);
    }
  }
  // End caps.
  const last = (points.length - 1) * 4;
  index.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  // Shared corners: smooth shading, like molded plastic (faceted, it bands along the curve).
  g.computeVertexNormals();
  return g;
}

/**
 * Safety glasses resting on the bench, as they'd be set down: a clear
 * wrap-around lens (one piece, notched for the nose) under a navy brow bar,
 * the temple arms open behind, each with a green ratchet section by the
 * hinge and a green tip. They rest on the lens's lower edge and the arm tips.
 * Local space: lens front toward +z, bench at y = 0.
 */
export function glassesGeometry() {
  const R = 0.085; // curvature of the wrap
  const A = 0.95; // half the wrap angle
  const H = 0.045; // lens height
  const at = (a: number, y: number, r = R) => new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r - R);
  // Lens outline: straight top under the brow bar; the bottom rises at the nose and rounds up at the outer corners.
  const bottom = (a: number) => 0.019 * Math.exp(-((a / 0.2) ** 2)) + 0.016 * THREE.MathUtils.smoothstep(Math.abs(a), 0.62, A) ** 1.5;
  const nA = 72;
  const nV = 8;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= nA; i += 1) {
    const a = -A + (2 * A * i) / nA;
    for (let k = 0; k <= nV; k += 1) {
      const y = THREE.MathUtils.lerp(bottom(a), H, k / nV);
      // Molded: bowed out a little at mid-height.
      const p = at(a, y, R + 0.003 * Math.sin((k / nV) * Math.PI));
      positions.push(p.x, p.y, p.z);
    }
  }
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

  // Brow bar along the top of the lens, a little past its ends.
  const brow = bar(
    Array.from({ length: 49 }, (_, i) => at(-A - 0.04 + ((2 * A + 0.08) * i) / 48, H - 0.004, R + 0.0015)),
    0.007,
    0.011,
  );

  // Temples: from the hinges straight back (spreading a little for the head), sloping down to the bench, tips bent down.
  const temple = (s: number) => {
    const hinge = at(s * (A + 0.04), H - 0.003, R + 0.0015);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      const back = 0.14 * t;
      const drop = THREE.MathUtils.lerp(0, H - 0.012, t) + 0.01 * THREE.MathUtils.smoothstep(t, 0.82, 1);
      pts.push(new THREE.Vector3(hinge.x + s * 0.016 * t, hinge.y - drop - 0.005, hinge.z - back));
    }
    return pts;
  };
  const temples = [-1, 1].map((s) => {
    const pts = temple(s);
    return { arm: bar(pts, 0.0042, 0.008), ratchet: bar(pts.slice(2, 8), 0.0052, 0.0095), tip: bar(pts.slice(16), 0.005, 0.0088) };
  });
  // Hinge blocks joining the brow bar to the temples.
  const hinges = [-1, 1].map((s) => bar([at(s * (A - 0.02), H - 0.006, R + 0.002), at(s * (A + 0.07), H - 0.006, R + 0.002).add(new THREE.Vector3(0, 0, -0.008))], 0.009, 0.012));
  return { lens, brow, temples, hinges };
}

/** Safety goggles, lens center at (x, z) on the bench, turned `yaw` about the vertical (0: lens front toward +z). */
