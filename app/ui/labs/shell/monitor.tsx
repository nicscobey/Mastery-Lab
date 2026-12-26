"use client";

import { Html } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "./pick";
import { RoundedBox } from "./stage/rounded-box";

// The room's lab computer, the same in every lab (docs/labs/unified-lab-ux.md:
// readings also appear on the room's computer). It shows the lab's results
// table: a picture of it from the bench, and the real page (crisp text,
// keyboard-usable) when the student goes to the computer. Clicking it is the
// pick "computer".

export const MONITOR = {
  position: new THREE.Vector3(0.6, 0, -0.24),
  rotationY: -0.36,
  screenW: 0.5,
  screenH: 0.29,
  screenY: 0.3,
};

/** The page on the screen, in CSS px. */
export const SCREEN_W = 760;
export const SCREEN_H = Math.round((SCREEN_W * MONITOR.screenH) / MONITOR.screenW);
// drei's <Html transform> renders 40 CSS px per world unit at scale 1.
const HTML_SCALE = MONITOR.screenW / (SCREEN_W / 40);

/** The middle of the screen (where Salty looks). */
export const SCREEN_AT = new THREE.Vector3(MONITOR.position.x, MONITOR.screenY, MONITOR.position.z);
/** Just above the screen (where the arrow marking it points). */
export const SCREEN_TOP = new THREE.Vector3(MONITOR.position.x, MONITOR.screenY + MONITOR.screenH / 2 + 0.03, MONITOR.position.z);

/** The camera square-on to the screen, with the screen up and to the right, clear of Salty's panel (bottom left). */
export function monitorView(): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const normal = new THREE.Vector3(Math.sin(MONITOR.rotationY), 0, Math.cos(MONITOR.rotationY));
  const right = new THREE.Vector3(Math.cos(MONITOR.rotationY), 0, -Math.sin(MONITOR.rotationY));
  const target = SCREEN_AT.clone().addScaledVector(right, -0.09).add(new THREE.Vector3(0, -0.04, 0));
  return { pos: target.clone().addScaledVector(normal, 0.86), target };
}

/** The computer: `live` shows the page `children`; otherwise the picture `table`. */
export function LabMonitor({ live, table, children }: { live: boolean; table: ScreenTable; children: React.ReactNode }) {
  const { screenW, screenH, screenY } = MONITOR;
  const body = useRef<THREE.Group>(null);
  const pick = usePick("computer", body);
  return (
    <group position={MONITOR.position} rotation={[0, MONITOR.rotationY, 0]}>
      {/* Stand */}
      <RoundedBox args={[0.22, 0.01, 0.17]} radius={0.004} position={[0, 0.005, 0.01]} castShadow receiveShadow>
        <meshStandardMaterial color="#2a2d31" roughness={0.45} metalness={0.4} />
      </RoundedBox>
      <RoundedBox args={[0.05, 0.16, 0.018]} radius={0.006} position={[0, 0.09, -0.04]} rotation={[-0.08, 0, 0]} castShadow>
        <meshStandardMaterial color="#2f3337" roughness={0.4} metalness={0.5} />
      </RoundedBox>
      {/* Body and thin bezel */}
      <group ref={body} position={[0, screenY, -0.02]} {...pick}>
        <RoundedBox args={[screenW + 0.016, screenH + 0.03, 0.022]} radius={0.006} castShadow>
          <meshStandardMaterial color="#1b1d20" roughness={0.35} metalness={0.3} />
        </RoundedBox>
        <mesh position={[0, 0, 0.0112]}>
          <planeGeometry args={[screenW, screenH]} />
          <meshStandardMaterial color="#0b1220" emissive="#0b1220" roughness={0.2} />
        </mesh>
        <mesh position={[0, -screenH / 2 - 0.009, 0.0113]}>
          <circleGeometry args={[0.0018, 12]} />
          <meshBasicMaterial color="#7ce0a2" toneMapped={false} />
        </mesh>
        {live ? (
          <Html transform position={[0, 0, 0.0116]} scale={HTML_SCALE} zIndexRange={[20, 0]}>
            {children}
          </Html>
        ) : (
          <ScreenImage table={table} />
        )}
      </group>
    </group>
  );
}

/** The results table as text, for the picture of the screen: the heading row, then a row per quantity (`strong`: worked out, not read). */
export type ScreenTable = { title: string; corner: string; columns: readonly string[]; rows: readonly { label: string; values: readonly string[]; strong?: boolean }[] };

/**
 * The table drawn into a texture, for views other than the computer (the
 * live page always draws above the 3D scene, so it's only used when looking
 * straight at the screen). Drawn again only when what it says changes.
 */
function ScreenImage({ table }: { table: ScreenTable }) {
  const says = JSON.stringify(table);
  const tex = useMemo(() => {
    const { title, corner, columns, rows: body } = JSON.parse(says) as ScreenTable;
    const w = 2048;
    const h = Math.round((w * MONITOR.screenH) / MONITOR.screenW);
    const s = w / 1024; // drawn at 2× for a sharper screen from the bench
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.scale(s, s);
    const W = w / s;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, h / s);
    ctx.fillStyle = "#003260";
    ctx.fillRect(0, 0, W, 64);
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 30px ui-sans-serif, system-ui, Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 28, 33);
    const x0 = 28;
    const labelW = 330;
    const colW = (W - 56 - labelW) / columns.length;
    const rowH = 58;
    const y0 = 96;
    const rows = [{ label: corner, values: columns, strong: false }, ...body];
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    rows.forEach((row, r) => {
      const y = y0 + r * rowH;
      ctx.fillStyle = r === 0 ? "#f1f5f9" : "#f8fafc";
      ctx.fillRect(x0, y, labelW, rowH);
      ctx.strokeRect(x0, y, labelW, rowH);
      ctx.fillStyle = "#0f172a";
      ctx.font = `${r === 0 ? 600 : 500} 22px ui-sans-serif, system-ui, Arial, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(row.label, x0 + 12, y + rowH / 2);
      columns.forEach((_, ci) => {
        const x = x0 + labelW + ci * colW;
        if (r === 0) {
          ctx.fillStyle = "#fffbeb";
          ctx.fillRect(x, y, colW, rowH);
        }
        ctx.strokeRect(x, y, colW, rowH);
        ctx.fillStyle = row.strong ? "#002a52" : "#0f172a";
        ctx.font = `${r === 0 || row.strong ? 600 : 500} 24px ui-monospace, Menlo, monospace`;
        ctx.textAlign = "center";
        ctx.fillText(row.values[ci] ?? "", x + colW / 2, y + rowH / 2);
      });
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
    return t;
  }, [says]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[0, 0, 0.0114]}>
      <planeGeometry args={[MONITOR.screenW, MONITOR.screenH]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}
