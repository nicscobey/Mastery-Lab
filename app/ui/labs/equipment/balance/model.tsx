"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../../shell/pick";
import { BALANCE } from "./index";

// The balance and its weigh boat. `reading` is a function so the display
// redraws every frame as it settles, without re-rendering React.

/** The display: a canvas texture and how to redraw it (only when what it shows changes). */
function makeDisplay() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  let last = "";
  return {
    tex,
    show(text: string, steady: boolean) {
      const key = `${text}|${steady}`;
      if (key === last) return;
      last = key;
      drawDisplay(c, text, steady);
      tex.needsUpdate = true;
    },
  };
}

function drawDisplay(c: HTMLCanvasElement, text: string, steady: boolean) {
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1d2a22";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#b8f5c4";
  ctx.font = "700 92px ui-monospace, Menlo, monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(text, c.width - 70, c.height / 2 + 4);
  ctx.font = "700 44px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("g", c.width - 18, c.height / 2 + 12);
  // The stability mark: a small circle, lit once the number has settled.
  if (steady) {
    ctx.beginPath();
    ctx.arc(26, 30, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}

export type BalanceReading = () => { text: string; steady: boolean };

export function Balance({ x, z, reading, boat }: { x: number; z: number; reading: BalanceReading; boat: React.ReactNode }) {
  const { w, d, h, pan } = BALANCE;
  const display = useMemo(() => makeDisplay(), []);
  useEffect(() => () => display.tex.dispose(), [display]);
  useFrame(() => {
    const r = reading();
    display.show(r.text, r.steady);
  });
  const tare = useRef<THREE.Mesh>(null);
  const panRef = useRef<THREE.Mesh>(null);
  const tarePick = usePick("tare", tare);
  const panPick = usePick("balance", panRef);
  return (
    <group position={[x, 0, z]}>
      {/* Body */}
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#e9ebee" roughness={0.5} />
      </mesh>
      {/* Sloped front panel with the display and keys */}
      <group position={[0, h - 0.008, d / 2 - 0.02]} rotation={[-0.5, 0, 0]}>
        <mesh>
          <boxGeometry args={[w * 0.92, 0.004, 0.05]} />
          <meshStandardMaterial color="#3b4652" roughness={0.6} />
        </mesh>
        <mesh position={[-0.03, 0.0025, -0.002]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.1, 0.025]} />
          <meshBasicMaterial map={display.tex} toneMapped={false} />
        </mesh>
        <mesh ref={tare} position={[0.065, 0.004, 0]} {...tarePick}>
          <boxGeometry args={[0.03, 0.004, 0.016]} />
          <meshStandardMaterial color="#2563eb" roughness={0.4} />
        </mesh>
      </group>
      {/* The pan */}
      <mesh ref={panRef} position={[0, pan.top - 0.002, pan.z]} castShadow receiveShadow {...panPick}>
        <cylinderGeometry args={[pan.r, pan.r, 0.004, 48]} />
        <meshPhysicalMaterial color="#c9ced3" metalness={1} roughness={0.28} />
      </mesh>
      <mesh position={[0, (pan.top + h) / 2, pan.z]}>
        <cylinderGeometry args={[0.012, 0.012, pan.top - h, 16]} />
        <meshStandardMaterial color="#9aa1a8" />
      </mesh>
      <group position={[0, pan.top, pan.z]}>{boat}</group>
    </group>
  );
}

/** The weigh boat: a shallow square tray (drawn at its base). */
export function WeighBoat() {
  const { size, h } = BALANCE.boat;
  const geo = useMemo(() => {
    // A frustum, open at the top: four sides and a floor.
    const g = new THREE.CylinderGeometry((size / 2) * Math.SQRT2, (size / 2) * Math.SQRT2 * 0.82, h, 4, 1, true);
    g.rotateY(Math.PI / 4);
    g.translate(0, h / 2, 0);
    return g;
  }, [size, h]);
  return (
    <group>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color="#f5f5f2" roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[size * 0.82, size * 0.82]} />
        <meshStandardMaterial color="#f0f0ec" roughness={0.6} />
      </mesh>
    </group>
  );
}
