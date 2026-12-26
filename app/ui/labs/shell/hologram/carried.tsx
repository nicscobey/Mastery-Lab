"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import type { HeldBy } from "./grips";
import { hands } from "./hands";
import { PROJECTOR } from "./places";
import { padTop } from "./pad";

/** A thing from a pad (a strip of metal, a beaker) while it's in the student's hand, and on its way home if it's let go too soon. Goes inside HologramTable. */
export function Carried({ what, pad, grip, children }: { what: string; pad: THREE.Vector3; /** How the hand holds it (grips.ts). */ grip: HeldBy; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const home = useRef<THREE.Vector3 | null>(null);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const { held } = hands;
    if (hands.returned?.what === what) {
      home.current = hands.returned.at.clone();
      hands.returned = null;
    }
    const inHand = held?.moved && held.index === null && held.what === what;
    if (inHand) {
      home.current = null;
      hands.grip = grip;
    }
    const to = padTop(pad);
    if (home.current && home.current.lerp(to, 1 - Math.exp(-Math.min(dt, 0.05) * 7)).distanceTo(to) < 0.01) home.current = null;
    const at = inHand ? held.at : home.current;
    g.visible = !!at;
    if (at) g.position.set(at.x, at.y, at.z - PROJECTOR.z);
  });
  return (
    <group ref={ref} visible={false}>
      {children}
    </group>
  );
}
