"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../../shell/pick";
import { ROD_R, SAMPLE_DISH, rodLength } from "./index";

/** The dish (its samples are drawn by the lab, where they are). */
export function SampleDish() {
  const profile = useMemo(
    () =>
      [
        [0, 0],
        [SAMPLE_DISH.r - 0.012, 0],
        [SAMPLE_DISH.r, SAMPLE_DISH.h],
        [SAMPLE_DISH.r - 0.002, SAMPLE_DISH.h],
        [SAMPLE_DISH.r - 0.013, 0.002],
        [0, 0.002],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  return (
    <mesh castShadow receiveShadow>
      <latheGeometry args={[profile, 48]} />
      <meshStandardMaterial color="#f4f1ea" roughness={0.35} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** One metal sample: a rod, lying along x (or standing, `upright`), its base at y = 0. */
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
