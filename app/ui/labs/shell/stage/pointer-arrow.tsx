"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";

// The next thing to click, marked the same way in every lab
// (docs/labs/unified-lab-ux.md, rule 7: "the thing to click next glows").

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
