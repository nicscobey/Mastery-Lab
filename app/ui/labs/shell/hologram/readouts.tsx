"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";

// The hologram's own displays: panels of light floating over it that say
// what it is right now. A null value: that one is switched off, because it's
// the question.

export type Readout = { title: string; value: string | null; change?: string | null; /** Wider for words. */ w: number };

const PX = 2600; // canvas px per meter

function picture(d: Readout, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(d.w * PX);
  c.height = Math.round(h * PX);
  const { width: W, height: H } = c;
  const ctx = c.getContext("2d")!;
  const font = "ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.fillStyle = "rgb(5 26 42 / 0.82)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgb(95 220 255 / 0.05)";
  for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 3);
  ctx.strokeStyle = "rgb(95 220 255 / 0.35)";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  ctx.strokeStyle = "#8fe9ff";
  ctx.lineWidth = 9;
  for (const [x, y, sx, sy] of [[5, 5, 1, 1], [W - 5, 5, -1, 1], [5, H - 5, 1, -1], [W - 5, H - 5, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x + sx * 34, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * 34);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#8fd6ee";
  ctx.font = `600 38px ${font}`;
  ctx.fillText(d.title, W / 2, 36);
  ctx.fillStyle = d.value === null ? "rgb(143 214 238 / 0.55)" : "#eafaff";
  // Long words are drawn smaller, not squeezed.
  let size = d.value === null ? 62 : 92;
  do ctx.font = `700 ${size}px ${font}`;
  while (ctx.measureText(d.value ?? "off").width > W - 44 && (size -= 4) > 52);
  ctx.fillText(d.value ?? "off", W / 2, d.change ? 122 : H * 0.6, W - 44);
  if (d.change && d.value !== null) {
    ctx.fillStyle = "#ffc24a";
    ctx.font = `700 58px ${font}`;
    ctx.fillText(d.change, W / 2, H - 40, W - 44);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function Panel({ d, h }: { d: Readout; h: number }) {
  const says = JSON.stringify(d);
  const map = useMemo(() => picture(JSON.parse(says), h), [says, h]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh renderOrder={5} raycast={() => null}>
      <planeGeometry args={[d.w, h]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** A row of them, centered on `at`, bent round toward the student. */
export function Readouts({ shown, at, h = 0.096, tilt = -0.12 }: { shown: readonly Readout[]; at: [number, number, number]; h?: number; tilt?: number }) {
  const gap = 0.012;
  const total = shown.reduce((s, d) => s + d.w, 0) + gap * (shown.length - 1);
  return (
    <group position={at} rotation={[tilt, 0, 0]}>
      {shown.map((d, i) => {
        const x = shown.slice(0, i).reduce((s, b) => s + b.w + gap, -total / 2) + d.w / 2;
        return (
          <group key={d.title} position={[x, 0, Math.abs(x) * 0.18]} rotation={[0, -x * 1.3, 0]}>
            <Panel d={d} h={h} />
          </group>
        );
      })}
    </group>
  );
}
