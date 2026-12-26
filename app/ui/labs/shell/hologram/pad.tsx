"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../pick";
import { haloMaterial, useMade } from "./light";
import { PROJECTOR } from "./places";

// A pad: where a hologram's pieces come from. It floats just over the
// table's near edge, a few of its pieces drifting over it, its name in
// front. Drag one into the light, or click for one.

export const PAD_R = 0.056;
/** How far the pads float over the turning top. */
const FLOAT = 0.014;

/** Places for `n` pads along the student's edge, all as near the middle. */
export function padPlaces(n: number): THREE.Vector3[] {
  const far = 0.485;
  const apart = Math.min(0.42, 2 / Math.max(1, n - 1));
  return Array.from({ length: n }, (_, i) => {
    const a = (i - (n - 1) / 2) * apart;
    return new THREE.Vector3(Math.sin(a) * far, FLOAT, PROJECTOR.z + Math.cos(a) * far);
  });
}
/** Where a pad's pieces float. */
export const padTop = (at: THREE.Vector3) => at.clone().setY(FLOAT + 0.05);

/** A loose cluster, its places in ball radii. */
const CLUSTER: [number, number, number][] = [[0, 0, 0], [2.1, 0.5, 0.3], [-2, 0.4, 0.5], [0.4, 0.3, 2.1], [-0.5, 0.6, -2], [0.6, 2.1, 0.4], [-1.4, 2, -0.9]];
const spot = new THREE.Matrix4();

function nameTexture(name: string) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext("2d")!;
  ctx.font = "700 74px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Dark behind it: the table's light lines turn underneath.
  const w = Math.min(508, ctx.measureText(name).width + 56);
  ctx.fillStyle = "rgb(4 14 24 / 0.86)";
  ctx.beginPath();
  ctx.roundRect(256 - w / 2, 4, w, 104, 52);
  ctx.fill();
  ctx.fillStyle = "#e6f8ff";
  ctx.fillText(name, 256, 60, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export type PadProps = {
  /** What it's called, on the table. */
  name: string;
  /** What clicking it is (shell/pick.tsx). */
  pickId: string;
  /** The lab's name for its pieces. */
  what: string;
  at: THREE.Vector3;
  color: string;
  /** One piece: its shape and size (a ball's radius), and its material (light.ts: ballMaterial). */
  piece?: { shape: THREE.BufferGeometry; r: number; material: THREE.Material };
  /** Or a real thing standing on it (a beaker, a strip of metal), from the pad's top. */
  children?: React.ReactNode;
  onHold: (e: ThreeEvent<PointerEvent>, what: string, at: THREE.Vector3) => void;
};

export function HologramPad({ name, pickId, what, at, color, piece, children, onHold }: PadProps) {
  const plate = useRef<THREE.Group>(null);
  const cluster = useRef<THREE.InstancedMesh>(null);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const pick = usePick(pickId, plate);
  const made = useMade(() => {
    const map = nameTexture(name);
    return {
      map,
      name: new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
      ring: new THREE.RingGeometry(PAD_R - 0.013, PAD_R + 0.005, 64),
      ringM: haloMaterial(color, PAD_R - 0.013, PAD_R + 0.005, 1.3),
      plate: new THREE.CylinderGeometry(PAD_R + 0.004, PAD_R + 0.008, 0.007, 48),
      plateM: new THREE.MeshStandardMaterial({ color: "#0c131b", roughness: 0.4, metalness: 0.5 }),
    };
  });
  const r = piece?.r ?? 0;
  useEffect(() => {
    const m = cluster.current;
    if (!m) return;
    const c = new THREE.Color(color);
    CLUSTER.forEach(([x, y, z], i) => {
      m.setMatrixAt(i, spot.makeTranslation(x * r, y * r, z * r));
      m.setColorAt(i, c);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [color, r]);
  useFrame(({ clock }) => {
    const m = cluster.current;
    if (!m || still) return;
    m.rotation.y = clock.elapsedTime * 0.35;
    m.position.y = 0.036 + Math.sin(clock.elapsedTime * 1.3 + at.x * 9) * 0.004;
  });
  return (
    <group position={[at.x, at.y, at.z - PROJECTOR.z]} {...pick} onPointerDown={(e: ThreeEvent<PointerEvent>) => (e.stopPropagation(), onHold(e, what, at))}>
      <group ref={plate}>
        <mesh geometry={made.plate} material={made.plateM} position={[0, 0.0035, 0]} />
        {/* A generous, invisible place to press (and its label goes over it, not over the pieces). */}
        <mesh position={[0, 0.035, 0.012]}>
          <boxGeometry args={[0.155, 0.08, 0.165]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
      <mesh geometry={made.ring} material={made.ringM} position={[0, 0.0078, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} raycast={() => null} />
      {piece && (
        <instancedMesh
          ref={(m) => {
            // The colors are made at once, so the shader is built with them.
            if (m && !m.instanceColor) m.setColorAt(0, new THREE.Color(color));
            cluster.current = m;
          }}
          args={[piece.shape, piece.material, CLUSTER.length]}
          position={[0, 0.036, 0]}
          frustumCulled={false}
          raycast={() => null}
        />
      )}
      {children && <group position={[0, 0.008, 0]}>{children}</group>}
      <mesh material={made.name} position={[0, 0.012, PAD_R + 0.026]} rotation={[-0.95, 0, 0]} renderOrder={4} raycast={() => null}>
        <planeGeometry args={[0.155, 0.034]} />
      </mesh>
    </group>
  );
}
