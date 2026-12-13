"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

// The 25 mL volumetric pipette (equipment/pipette/index.ts).

/** A 25 mL volumetric pipette with a pipette filler on top. Origin at the tip; `fill` 0…1 shows the acid drawn up. */
export function Pipette({ fill }: { fill: React.RefObject<number> }) {
  const liquid = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!liquid.current) return;
    const f = fill.current ?? 0;
    liquid.current.visible = f > 0.01;
    liquid.current.scale.y = Math.max(0.001, f);
  });
  const profile = useMemo(
    () =>
      [
        [0.0012, 0],
        [0.0032, 0.03],
        [0.0034, 0.15],
        [0.011, 0.175],
        [0.011, 0.245],
        [0.0034, 0.27],
        [0.0034, 0.42],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
    [],
  );
  return (
    <group>
      <mesh>
        <latheGeometry args={[profile, 24]} />
        <meshPhysicalMaterial color="#f4f8fb" transparent opacity={0.35} roughness={0.04} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* The 25.00 mL mark. */}
      <mesh position={[0, 0.33, 0]}>
        <cylinderGeometry args={[0.0036, 0.0036, 0.0012, 20, 1, true]} />
        <meshBasicMaterial color="#1a2433" />
      </mesh>
      {/* Acid in the pipette, filling from the tip up to the mark. */}
      <group ref={liquid} visible={false}>
        <mesh position={[0, 0.165, 0]}>
          <cylinderGeometry args={[0.0028, 0.0028, 0.33, 12]} />
          <meshPhysicalMaterial color="#dfeaf3" transparent opacity={0.5} roughness={0.05} />
        </mesh>
        <mesh position={[0, 0.21, 0]}>
          <cylinderGeometry args={[0.0102, 0.0102, 0.068, 20]} />
          <meshPhysicalMaterial color="#dfeaf3" transparent opacity={0.4} roughness={0.05} />
        </mesh>
      </group>
      {/* Pipette filler: a red rubber bulb. */}
      <mesh position={[0, 0.445, 0]}>
        <sphereGeometry args={[0.014, 20, 14]} />
        <meshPhysicalMaterial color="#b3262d" roughness={0.5} sheen={0.4} />
      </mesh>
    </group>
  );
}
