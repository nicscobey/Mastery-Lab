"use client";

import { useRef } from "react";
import type * as THREE from "three";
import { usePick } from "../../shell/pick";
import { ROD_R, rodLength } from "./index";

/** One metal sample: a rod, standing on its end (or lying along x, `upright` false), its base at y = 0. */
export function MetalSample({ id, volumeML, upright = false, wet = false }: { id: string; volumeML: number; upright?: boolean; wet?: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const len = rodLength(volumeML);
  return (
    <group ref={ref} {...pick}>
      <mesh position={upright ? [0, len / 2, 0] : [0, ROD_R, 0]} rotation={upright ? [0, 0, 0] : [0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[ROD_R, ROD_R, len, 28]} />
        <meshPhysicalMaterial color="#b9bec4" metalness={1} roughness={wet ? 0.12 : 0.3} clearcoat={wet ? 1 : 0} />
      </mesh>
    </group>
  );
}
