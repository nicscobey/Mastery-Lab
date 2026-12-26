import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// The shape of drei's RoundedBox, built once for each size. Smoothing its
// edges takes about 12 ms a box, and drei does it again for every box: the
// room's cabinet doors alone froze the page for a second and a half as a lab
// opened. Shared by every box of that size, so never change or dispose one.

const EPS = 0.00001;
const BEVEL_SEGMENTS = 4;
const CREASE_ANGLE = 0.4;

export type BoxSize = [width: number, height: number, depth: number];
const built = new Map<string, THREE.BufferGeometry>();

export function roundedBoxGeometry([w, h, d]: BoxSize, radius: number, smoothness: number): THREE.BufferGeometry {
  // To a hundredth of a millimeter: sizes worked out two ways still match.
  const key = [w, h, d, radius].map((n) => n.toFixed(5)).join() + `,${smoothness}`;
  let g = built.get(key);
  if (!g) built.set(key, (g = build(w, h, d, radius, smoothness)));
  return g;
}

function build(w: number, h: number, d: number, radius: number, smoothness: number) {
  const shape = new THREE.Shape();
  const r = radius - EPS;
  shape.absarc(EPS, EPS, EPS, -Math.PI / 2, -Math.PI, true);
  shape.absarc(EPS, h - r * 2, EPS, Math.PI, Math.PI / 2, true);
  shape.absarc(w - r * 2, h - r * 2, EPS, Math.PI / 2, 0, true);
  shape.absarc(w - r * 2, EPS, EPS, 0, -Math.PI / 2, true);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d - radius * 2,
    bevelEnabled: true,
    bevelSegments: BEVEL_SEGMENTS * 2,
    steps: 1,
    bevelSize: r,
    bevelThickness: radius,
    curveSegments: smoothness,
  });
  g.center();
  return toCreasedNormals(g, CREASE_ANGLE);
}
