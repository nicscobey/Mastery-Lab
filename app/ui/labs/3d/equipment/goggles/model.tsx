"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { glassesGeometry } from "./geometry";

// Safety goggles: one model, drawn on the bench and in the hand (equipment/goggles/index.ts).

/** Pacifica navy and green (the brand colors). */
const NAVY = "#003260";
const GREEN = "#009041";

export function SafetyGoggles({ x, z, yaw = 0 }: { x: number; z: number; yaw?: number }) {
  const g = useMemo(() => glassesGeometry(), []);
  const mats = useMemo(
    () => ({
      navy: new THREE.MeshPhysicalMaterial({ color: NAVY, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
      green: new THREE.MeshPhysicalMaterial({ color: GREEN, roughness: 0.4, clearcoat: 0.5 }),
      lens: new THREE.MeshPhysicalMaterial({
        color: "#eef6fb",
        transparent: true,
        opacity: 0.2,
        roughness: 0.04,
        clearcoat: 1,
        envMapIntensity: 1.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      [g.lens, g.brow, ...g.hinges, ...g.temples.flatMap((t) => [t.arm, t.ratchet, t.tip])].forEach((x) => x.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [g, mats],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh geometry={g.lens} material={mats.lens} renderOrder={2} />
      <mesh geometry={g.brow} material={mats.navy} castShadow />
      {g.hinges.map((h, i) => (
        <mesh key={i} geometry={h} material={mats.navy} castShadow />
      ))}
      {g.temples.map((t, i) => (
        <group key={i}>
          <mesh geometry={t.arm} material={mats.navy} castShadow />
          <mesh geometry={t.ratchet} material={mats.green} />
          <mesh geometry={t.tip} material={mats.green} castShadow />
        </group>
      ))}
    </group>
  );
}
