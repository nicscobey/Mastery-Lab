"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../../shell/pick";
import { BALANCE, PANEL_MID, PANEL_RUN } from "./index";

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

/** The Tare key's label: a canvas texture, drawn once. */
function makeTareLabel() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#2563eb";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 82px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("TARE", c.width / 2, c.height / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The console's wedge: a right triangle across the balance (face up the slope), extruded across. */
function makeWedge() {
  const { front, rise } = BALANCE.panel;
  const shape = new THREE.Shape();
  // In (z, y), drawn as (x, y) and turned so x runs along the balance's z.
  shape.moveTo(0, 0);
  shape.lineTo(-PANEL_RUN, 0);
  shape.lineTo(-PANEL_RUN, rise);
  shape.closePath();
  const width = BALANCE.w * 0.94;
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Extruded along z: turn so the extrusion runs along x and the shape's x along z.
  g.rotateY(-Math.PI / 2);
  g.translate(width / 2, BALANCE.h - 0.0005, front);
  return g;
}

export function Balance({
  x,
  z,
  reading,
  boat,
  tareNext = false,
}: {
  x: number;
  z: number;
  reading: BalanceReading;
  boat: React.ReactNode;
  /** The Tare key is the next thing to press: it pulses. */
  tareNext?: boolean;
}) {
  const { w, d, h, pan, panel, display: shown, tare: key } = BALANCE;
  const display = useMemo(() => makeDisplay(), []);
  const tareLabel = useMemo(() => makeTareLabel(), []);
  const wedge = useMemo(() => makeWedge(), []);
  useEffect(
    () => () => {
      display.tex.dispose();
      tareLabel.dispose();
      wedge.dispose();
    },
    [display, tareLabel, wedge],
  );
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const r = reading();
    display.show(r.text, r.steady);
    if (glow.current) glow.current.opacity = tareNext ? 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.2)) : 0;
  });
  const tare = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const tarePick = usePick("tare", tare);
  // Anywhere on the balance (its body, console, pan) is the balance; the Tare key is its own.
  const balancePick = usePick("balance", body);
  return (
    <group position={[x, 0, z]}>
      <group ref={body} {...balancePick}>
        {/* Body */}
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#e9ebee" roughness={0.5} />
        </mesh>
        {/* The console, and the display on its face */}
        <mesh geometry={wedge} castShadow receiveShadow>
          <meshStandardMaterial color="#3b4652" roughness={0.6} />
        </mesh>
        <group position={PANEL_MID} rotation={[panel.tilt, 0, 0]}>
          <mesh position={[shown.x, 0.0008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[shown.w, shown.h]} />
            <meshBasicMaterial map={display.tex} toneMapped={false} />
          </mesh>
        </group>
        {/* The pan */}
        <mesh position={[0, pan.top - 0.002, pan.z]} castShadow receiveShadow>
          <cylinderGeometry args={[pan.r, pan.r, 0.004, 48]} />
          <meshPhysicalMaterial color="#c9ced3" metalness={1} roughness={0.28} />
        </mesh>
        <mesh position={[0, (pan.top + h) / 2, pan.z]}>
          <cylinderGeometry args={[0.012, 0.012, pan.top - h, 16]} />
          <meshStandardMaterial color="#9aa1a8" />
        </mesh>
      </group>
      {/* The Tare key: a big labeled key, with a generous invisible hit area round it */}
      <group position={PANEL_MID} rotation={[panel.tilt, 0, 0]}>
        <group ref={tare} position={[key.x, 0, 0]} {...tarePick}>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[key.w, 0.004, key.h]} />
            <meshStandardMaterial color="#1e4fd0" roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.0042, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[key.w * 0.96, key.h * 0.92]} />
            <meshBasicMaterial map={tareLabel} toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.006, 0]}>
            <boxGeometry args={[key.w + 0.014, 0.012, key.h + 0.012]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </group>
        {/* Its pulse, when it's the next thing to press (as titration marks the next bottle) */}
        <mesh position={[key.x, 0.0009, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.7, 1]} renderOrder={3}>
          <ringGeometry args={[key.w / 2 + 0.002, key.w / 2 + 0.006, 48]} />
          <meshBasicMaterial ref={glow} color="#ffb020" transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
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
