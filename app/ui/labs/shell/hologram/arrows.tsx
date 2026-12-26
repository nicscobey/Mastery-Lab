"use client";

import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { useMade } from "./light";

/** An arrow that ends at `tip`, pointing along `way`. */
export type Arrow = { tip: [number, number, number]; way: [number, number, number]; long: number };

const HEAD = 0.024;
const up = new THREE.Vector3(0, 1, 0);
const way = new THREE.Vector3();
const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const turn = new THREE.Quaternion();
const m4 = new THREE.Matrix4();

/** Pushes, as solid arrows: however many there are, it's one draw for the shafts and one for the heads. */
export function HoloArrows({ arrows, color }: { arrows: readonly Arrow[]; color: string }) {
  const shafts = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const made = useMade(() => ({ shaft: new THREE.CylinderGeometry(0.0038, 0.0038, 1, 12), head: new THREE.ConeGeometry(0.011, HEAD, 20), light: new THREE.MeshBasicMaterial({ color, toneMapped: false }) }));
  useLayoutEffect(() => {
    const [s, h] = [shafts.current, heads.current];
    if (!s || !h) return;
    arrows.forEach((a, i) => {
      way.set(...a.way).normalize();
      turn.setFromUnitVectors(up, way);
      spot.set(...a.tip).addScaledVector(way, -HEAD / 2);
      h.setMatrixAt(i, m4.compose(spot, turn, size.set(1, 1, 1)));
      const shaft = a.long - HEAD;
      spot.set(...a.tip).addScaledVector(way, -HEAD - shaft / 2);
      s.setMatrixAt(i, m4.compose(spot, turn, size.set(1, shaft, 1)));
    });
    s.instanceMatrix.needsUpdate = h.instanceMatrix.needsUpdate = true;
  }, [arrows]);
  return (
    <group key={arrows.length}>
      <instancedMesh ref={shafts} args={[made.shaft, made.light, arrows.length]} frustumCulled={false} raycast={() => null} />
      <instancedMesh ref={heads} args={[made.head, made.light, arrows.length]} frustumCulled={false} raycast={() => null} />
    </group>
  );
}
