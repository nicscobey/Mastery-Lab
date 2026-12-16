import * as THREE from "three";

// The fur's vertex attributes (see fur.tsx). No React here: Salty's geometry
// is built in a Web Worker (build.worker.ts), which imports this.

/** Adds fur attributes to a geometry from functions of each vertex's position and normal. */
export function furAttributes(
  geometry: THREE.BufferGeometry,
  paint: (p: THREE.Vector3, n: THREE.Vector3) => { color: THREE.Color; length: number; flow: THREE.Vector3 },
) {
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const lengths = new Float32Array(count);
  const flows = new Float32Array(count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i += 1) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const { color, length, flow } = paint(p, n);
    colors.set([color.r, color.g, color.b], i * 3);
    lengths[i] = length;
    flows.set([flow.x, flow.y, flow.z], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("furLen", new THREE.BufferAttribute(lengths, 1));
  geometry.setAttribute("furFlow", new THREE.BufferAttribute(flows, 3));
  return geometry;
}

/**
 * The same skin with only its furry triangles (any corner with fur): shells
 * over bare or covered skin (under clothes) would only cost fill rate.
 */
export function furryPart(geometry: THREE.BufferGeometry, min = 0.0004) {
  const len = geometry.getAttribute("furLen");
  const index = geometry.getIndex();
  if (!index) return geometry;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    if (Math.max(len.getX(a), len.getX(b), len.getX(c)) > min) kept.push(a, b, c);
  }
  const part = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) part.setAttribute(name, attr);
  part.setIndex(kept);
  part.computeBoundingSphere();
  return part;
}
