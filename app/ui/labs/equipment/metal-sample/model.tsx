"use client";

import { useEffect, useMemo, useRef } from "react";
import type * as THREE from "three";
import { usePick } from "../../shell/pick";
import { labelTexture } from "../../shell/stage/textures";
import { ROD_R, rodLength } from "./index";

/**
 * One metal sample: a rod, standing on its end (or lying along x, `upright`
 * false), its base at y = 0. `number` is stamped near its top, facing the
 * student. `easy`: a wider, invisible area to click (a thin rod is a small
 * target from the bench).
 */
export function MetalSample({ id, volumeML, upright = false, wet = false, number, easy = false }: { id: string; volumeML: number; upright?: boolean; wet?: boolean; number?: number; easy?: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const len = rodLength(volumeML);
  return (
    <group ref={ref} {...pick}>
      <mesh position={upright ? [0, len / 2, 0] : [0, ROD_R, 0]} rotation={upright ? [0, 0, 0] : [0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[ROD_R, ROD_R, len, 28]} />
        <meshPhysicalMaterial color="#b9bec4" metalness={1} roughness={wet ? 0.12 : 0.3} clearcoat={wet ? 1 : 0} />
      </mesh>
      {upright && number !== undefined && <Stamp number={number} y={len - 0.013} />}
      {upright && easy && (
        <mesh position={[0, len / 2, 0]}>
          <cylinderGeometry args={[0.02, 0.02, len + 0.012, 12]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}
    </group>
  );
}

/** The sample's number, stamped into the metal. */
function Stamp({ number, y }: { number: number; y: number }) {
  const tex = useMemo(() => labelTexture([{ text: String(number), size: 200, weight: 800, color: "#17212b" }], { width: 208, height: 256, background: "rgba(0,0,0,0)" }), [number]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[0, y, 0]}>
      <cylinderGeometry args={[ROD_R + 0.0002, ROD_R + 0.0002, 0.016, 20, 1, true, -0.72, 1.44]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  );
}
