"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useGlass } from "../../shell/stage/materials";
import { usePick } from "../../shell/pick";
import type { Quality } from "../../shell/stage/quality";
import { BEAKER_250, beakerLevelY } from "./index";

const { rOuter, rInner, h, floor } = BEAKER_250;

/** The beaker with `mL` of water (`id`: its pick id, so a lab can have two). */
export function Beaker({ mL, quality, id = "beaker" }: { mL: number; quality: Quality; id?: string }) {
  const glass = useGlass(quality, 0.002);
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const shell = useMemo(
    () =>
      [
        [rOuter - 0.002, 0],
        [rOuter, 0.002],
        [rOuter, h - 0.002],
        [rOuter + 0.0025, h],
        [rInner, h],
        [rInner, floor],
        [0, floor],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  const top = beakerLevelY(mL);
  return (
    <group ref={ref} {...pick}>
      {mL > 0.5 && (
        <mesh position={[0, (floor + top) / 2, 0]} renderOrder={1}>
          <cylinderGeometry args={[rInner - 0.0002, rInner - 0.0002, top - floor, 40]} />
          <meshPhysicalMaterial color="#cfe6f5" transparent opacity={0.35} roughness={0.05} depthWrite={false} />
        </mesh>
      )}
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 48]} />
      </mesh>
      {[50, 100, 150, 200].map((v) => (
        <mesh key={v} position={[0, beakerLevelY(v), 0]} renderOrder={2}>
          <cylinderGeometry args={[rOuter + 0.0002, rOuter + 0.0002, 0.0012, 24, 1, true, -0.35, 0.3]} />
          <meshBasicMaterial color="#f8f8f6" />
        </mesh>
      ))}
    </group>
  );
}
