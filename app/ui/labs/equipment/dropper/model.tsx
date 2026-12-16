"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { DROPPER_PINCH_YAW } from "../../shell/hands/hand-pose";

// The indicator dropper: one model, drawn seated in its bottle and in the hand (equipment/dropper/index.ts).

/**
 * The indicator dropper. Origin at the tip. `squeeze` (0…1, read each frame)
 * squashes the bulb between the thumb and index finger (along DROPPER_PINCH_YAW).
 */
export function Dropper({ squeeze, castShadow = false }: { squeeze?: React.RefObject<number>; /** On the bench (in its bottle) it casts a shadow; in the hand it doesn't. */ castShadow?: boolean }) {
  const squash = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!squash.current) return;
    const s = squeeze?.current ?? 0;
    // Pressed in by up to 1.6 mm a side (of 6.2 mm), bulging a little the other way.
    squash.current.scale.set(1 - 0.26 * s, 1, 1 + 0.1 * s);
  });
  const bulb = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i += 1) {
      const a = (i / 16) * Math.PI;
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.sin(a) * 0.0062), 0.009 - Math.cos(a) * 0.012));
    }
    return new THREE.LatheGeometry(pts, 24);
  }, []);
  useEffect(() => () => bulb.dispose(), [bulb]);
  return (
    <group>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.0028, 0.0012, 0.06, 16]} />
        <meshPhysicalMaterial color="#f4f8fb" transparent opacity={0.5} roughness={0.05} clearcoat={1} />
      </mesh>
      <mesh position={[0, 0.064, 0]} castShadow={castShadow}>
        <cylinderGeometry args={[0.0078, 0.0078, 0.01, 24]} />
        <meshStandardMaterial color="#1c1d20" roughness={0.5} />
      </mesh>
      <group rotation={[0, -DROPPER_PINCH_YAW, 0]}>
        <group ref={squash}>
          <mesh geometry={bulb} position={[0, 0.069, 0]} rotation={[0, DROPPER_PINCH_YAW, 0]} castShadow={castShadow}>
            <meshPhysicalMaterial color="#232325" roughness={0.55} sheen={0.4} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
