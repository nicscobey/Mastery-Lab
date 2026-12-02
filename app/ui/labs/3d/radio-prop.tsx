"use client";

import { RoundedBox } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { labelTexture } from "./textures";

// A small tabletop radio on the bench (Pacifica navy and green): its lit
// display shows the channel, and clicking it tunes to the next one, like
// turning the dial. The full list is in the Radio menu at the top.

/** At the left end of the bench, beside Salty (out of the student's way). */
export const RADIO_AT = new THREE.Vector3(-0.93, 0, -0.3);
const W = 0.15;
const H = 0.085;
const D = 0.06;

/** The speaker grille: rows of holes in a green panel. */
function grilleTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#007a37";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#0c2a1a";
  for (let y = 12; y < 256; y += 18) {
    for (let x = (y / 18) % 2 ? 12 : 21; x < 256; x += 18) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function RadioProp({
  channel,
  on,
  onNext,
  hover,
  leave,
}: {
  channel: string;
  on: boolean;
  onNext: () => void;
  hover: (label: string) => (e: ThreeEvent<PointerEvent>) => void;
  leave: () => void;
}) {
  const grille = useMemo(() => grilleTexture(), []);
  const display = useMemo(
    () =>
      labelTexture([{ text: on ? channel : "Off", size: 58, weight: 700, color: on ? "#bff5d0" : "#5d6b66" }], {
        width: 384,
        height: 96,
        background: on ? "#0d2b1c" : "#101614",
      }),
    [channel, on],
  );
  const mats = useMemo(
    () => ({
      body: new THREE.MeshPhysicalMaterial({ color: "#003260", roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
      grille: new THREE.MeshStandardMaterial({ map: grille, roughness: 0.6 }),
      knob: new THREE.MeshStandardMaterial({ color: "#d9dde2", roughness: 0.3, metalness: 0.6 }),
      antenna: new THREE.MeshStandardMaterial({ color: "#cfd4da", roughness: 0.2, metalness: 1 }),
    }),
    [grille],
  );
  const screen = useMemo(() => new THREE.MeshBasicMaterial({ map: display, toneMapped: false }), [display]);
  useEffect(() => () => void (screen.dispose(), display.dispose()), [screen, display]);
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      grille.dispose();
    },
    [mats, grille],
  );
  return (
    <group
      position={RADIO_AT.toArray()}
      // Turned toward the student.
      rotation={[0, 0.5, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onNext();
      }}
      onPointerOver={hover(`Radio: ${on ? channel : "off"}. Click for the next channel`)}
      onPointerOut={leave}
    >
      <RoundedBox args={[W, H, D]} radius={0.012} smoothness={4} position={[0, H / 2, 0]} material={mats.body} castShadow receiveShadow />
      {/* Speaker grille (left) and display (right). */}
      <mesh position={[-W * 0.2, H * 0.5, D / 2 + 0.0005]} material={mats.grille}>
        <planeGeometry args={[W * 0.48, H * 0.72]} />
      </mesh>
      <mesh position={[W * 0.25, H * 0.66, D / 2 + 0.0005]} material={screen}>
        <planeGeometry args={[W * 0.38, H * 0.24]} />
      </mesh>
      {/* Two knobs under the display. */}
      {[0.15, 0.35].map((x) => (
        <mesh key={x} position={[W * x, H * 0.3, D / 2 + 0.004]} rotation={[Math.PI / 2, 0, 0]} material={mats.knob} castShadow>
          <cylinderGeometry args={[0.009, 0.01, 0.008, 24]} />
        </mesh>
      ))}
      {/* Handle on top, and a telescopic antenna. */}
      <mesh position={[0, H - 0.002, 0]} material={mats.body} castShadow>
        <torusGeometry args={[0.035, 0.004, 10, 32, Math.PI]} />
      </mesh>
      <mesh position={[W * 0.42, H + 0.06, -D * 0.25]} rotation={[0, 0, -0.35]} material={mats.antenna} castShadow>
        <cylinderGeometry args={[0.0012, 0.002, 0.13, 8]} />
      </mesh>
    </group>
  );
}
