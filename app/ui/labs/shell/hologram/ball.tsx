"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { ballMaterial } from "./light";

const shape = new THREE.SphereGeometry(1, 32, 24);
const light = ballMaterial(null);
const spot = new THREE.Matrix4();
const tint = new THREE.Color();

/** One ball of light, for models put together by hand. For many that move, use HoloParticles. */
export function HoloBall({ r, color }: { r: number; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current!;
    m.setMatrixAt(0, spot.makeScale(r, r, r));
    m.setColorAt(0, tint.set(color));
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
  }, [r, color]);
  useEffect(() => {
    const m = ref.current!;
    return () => void m.dispose();
  }, []);
  // Its shape and light are shared by every ball, so they aren't freed with it.
  return <instancedMesh ref={ref} args={[shape, light, 1]} frustumCulled={false} raycast={() => null} dispose={null} />;
}
