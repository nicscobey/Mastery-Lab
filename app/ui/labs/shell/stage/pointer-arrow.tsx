"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";
import type { MeshBasicMaterial } from "three";

// The next thing to click, marked the same way in every lab
// (docs/labs/unified-lab-ux.md, rule 7: "the thing to click next glows"):
// a bobbing arrow above it and a pulsing amber ring round its foot.

/** A bobbing arrow pointing down at a spot on the bench. */
export function PointerArrow({ at, size = 1 }: { at: THREE.Vector3; size?: number }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    // A bounce: quick down to the tip, slower back up.
    if (group.current) group.current.position.y = at.y + 0.014 * size * Math.abs(Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <group ref={group} position={[at.x, at.y, at.z]} scale={size}>
      <mesh position={[0, 0.008, 0]} rotation={[Math.PI, 0, 0]} renderOrder={6}>
        <coneGeometry args={[0.009, 0.016, 24]} />
        <meshBasicMaterial color="#ffb020" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.03, 0]} renderOrder={6}>
        <cylinderGeometry args={[0.0032, 0.0032, 0.028, 16]} />
        <meshBasicMaterial color="#ffb020" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** A pulsing amber ring lying flat round a spot (its center, at the height it lies). */
export function PulseRing({ at, radius }: { at: THREE.Vector3; radius: number }) {
  const mat = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <mesh position={[at.x, at.y, at.z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
      <ringGeometry args={[radius, radius + 0.006, 64]} />
      <meshBasicMaterial ref={mat} color="#ffb020" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
