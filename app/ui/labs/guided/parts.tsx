"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

// Signs that always face the student, for labelling what's in the window.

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
export function Sign({ text, color, halo = null, size, lift, offset, opacity }: { text: string; color: string; halo?: string | null; size: number; /** How far toward the student, from the ball's middle. */ lift: number; offset?: readonly [number, number]; opacity?: React.RefObject<number> }) {
  const map = useMemo(() => signTexture(text, color, halo), [text, color, halo]);
  useEffect(() => () => map.dispose(), [map]);
  const ref = useRef<THREE.Sprite>(null);
  useFrame(({ camera }) => {
    const s = ref.current;
    const parent = s?.parent;
    if (!s || !parent) return;
    parent.getWorldPosition(here);
    toCamera.copy(camera.position).sub(here).normalize().multiplyScalar(lift);
    here.add(toCamera);
    if (offset) {
      here.add(side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(offset[0]));
      here.add(side.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(offset[1]));
    }
    s.position.copy(parent.worldToLocal(here));
    if (opacity) s.material.opacity = opacity.current;
  });
  return (
    <sprite ref={ref} scale={[size * 2, size, 1]} raycast={() => {}} renderOrder={4}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}
