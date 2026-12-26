"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { El } from "@/lib/labs/molecules/chem";
import { glows } from "../guided/things";
import { HoloBall } from "../shell/hologram/ball";
import { HOLO } from "../shell/hologram/light";
import { COLORS } from "./places";

// The small pieces every model is made of: balls with their symbol on them,
// sticks, lone pairs, and signs that always face the student. All of them are
// drawn in the hologram table's light (shell/hologram).

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Text on a clear background, to go over a ball. */
function signTexture(text: string, color: string, halo: string | null) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.font = "700 92px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = 18;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 128, 68, 230);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 68, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const toCamera = new THREE.Vector3();
const here = new THREE.Vector3();
const side = new THREE.Vector3();

/**
 * A sign that faces the student from just in front of its ball, wherever the
 * model is turned. `offset`: moved to the right and up, as seen (for δ+ and δ−).
 */
export function Sign({ text, color, halo = null, size, lift, offset }: { text: string; color: string; halo?: string | null; size: number; /** How far toward the student, from the ball's middle. */ lift: number; offset?: readonly [number, number] }) {
  const map = useMemo(() => signTexture(text, color, halo), [text, color, halo]);
  useEffect(() => () => map.dispose(), [map]);
  const ref = useRef<THREE.Sprite>(null);
  useFrame(({ camera }) => {
    const s = ref.current;
    const parent = s?.parent;
    if (!s || !parent) return;
    parent.getWorldPosition(here);
    // Meters, whatever size the model is drawn.
    const size = parent.matrixWorld.getMaxScaleOnAxis();
    toCamera.copy(camera.position).sub(here).normalize().multiplyScalar(lift * size);
    here.add(toCamera);
    if (offset) {
      here.add(side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(offset[0] * size));
      here.add(side.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(offset[1] * size));
    }
    s.position.copy(parent.worldToLocal(here));
  });
  return (
    <sprite ref={ref} scale={[size * 2, size, 1]} raycast={() => {}} renderOrder={4}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** Behind every sign, so it reads on any color. */
const DARK = "#0b1420";
/** An atom: `el` null is the plain model ball of the shape builder. */
export function Ball({ el, r, plain = "#9db4c4", mark }: { el: El | null; r: number; plain?: string; /** Written instead of the symbol (Cl⁻). */ mark?: string }) {
  return (
    <group>
      <HoloBall r={r} color={el ? COLORS[el] : plain} />
      {el && <Sign text={mark ?? el} color="#ffffff" halo={DARK} size={r * 1.25} lift={r * 1.03} />}
    </group>
  );
}

export const POSITIVE = "#8fbcff";
export const NEGATIVE = "#ff9a90";
/** δ+ or δ−, up and to the right of its atom. */
export function Delta({ charge, r }: { charge: 1 | -1; r: number }) {
  return <Sign text={charge === 1 ? "δ+" : "δ−"} color={charge === 1 ? POSITIVE : NEGATIVE} halo={DARK} size={0.034} lift={r * 1.3} offset={[r * 0.9 + 0.008, r * 0.9 + 0.004]} />;
}

/** Sticks for a bond, along +y from `from` to `to`: one, two or three. */
export function Sticks({ order, from, to, color = "#a9c6d6" }: { order: 1 | 2 | 3; from: number; to: number; color?: string }) {
  const gap = 0.0125;
  return (
    <>
      {Array.from({ length: order }, (_, i) => (
        <mesh key={i} position={[(i - (order - 1) / 2) * gap, (from + to) / 2, 0]}>
          <cylinderGeometry args={[order === 1 ? 0.0058 : 0.0042, order === 1 ? 0.0058 : 0.0042, to - from, 16]} />
          <meshStandardMaterial {...glows(color)} roughness={0.45} />
        </mesh>
      ))}
    </>
  );
}

/** A lone pair, along +y: a soft lobe with its two electrons in it. */
export function LonePair({ from }: { from: number }) {
  return (
    <group position={[0, from + 0.024, 0]}>
      <mesh scale={[0.021, 0.032, 0.021]} renderOrder={2}>
        <sphereGeometry args={[1, 28, 20]} />
        <meshStandardMaterial {...glows("#ffcf5c")} transparent opacity={0.5} roughness={0.5} depthWrite={false} />
      </mesh>
      {[-1, 1].map((k) => (
        <group key={k} position={[k * 0.0085, 0.006, 0]}>
          <HoloBall r={0.0056} color="#ffffff" />
        </group>
      ))}
    </group>
  );
}

const GOLD = HOLO.gold;
/** A bond dipole, along +y between the balls and beside the bond: its tail crossed like a plus, its head at the δ− atom. */
export function DipoleArrow({ from, to, flip }: { from: number; to: number; /** Points at the center atom. */ flip: boolean }) {
  const length = to - from;
  return (
    <group position={[0.0245, (from + to) / 2, 0]} rotation={[0, 0, flip ? Math.PI : 0]}>
      <mesh position={[0, -0.006, 0]}>
        <cylinderGeometry args={[0.0028, 0.0028, length - 0.012, 12]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} />
      </mesh>
      <mesh position={[0, length / 2 - 0.007, 0]}>
        <coneGeometry args={[0.0085, 0.018, 20]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} />
      </mesh>
      <mesh position={[0, -length / 2 + 0.009, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.0026, 0.0026, 0.018, 12]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} />
      </mesh>
    </group>
  );
}
