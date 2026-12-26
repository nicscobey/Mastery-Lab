"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";

const FONT = "600 84px ui-sans-serif, system-ui, Arial, sans-serif";
function picture(text: string, color: string) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = FONT;
  c.width = Math.ceil(ctx.measureText(text).width) + 28;
  c.height = 112;
  ctx.font = FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#04101c";
  ctx.strokeText(text, c.width / 2, 60);
  ctx.fillStyle = color;
  ctx.fillText(text, c.width / 2, 60);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, wide: c.width / c.height };
}

/** A few words beside something in the light, always facing the student. `size`: how tall. */
export function HoloWords({ text, at, size = 0.038, color = "#e6f8ff" }: { text: string; at: [number, number, number]; size?: number; color?: string }) {
  const { map, wide } = useMemo(() => picture(text, color), [text, color]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <sprite position={at} scale={[size * wide, size, 1]} renderOrder={5} raycast={() => null}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}
