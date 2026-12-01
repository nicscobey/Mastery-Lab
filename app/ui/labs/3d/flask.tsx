"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RGBA } from "@/lib/labs/titration/indicators";
import { hoverCursor, type View } from "./burette";
import { TILE_TOP, flaskInnerRadius, flaskLiquidProfile, flaskLiquidTop, flaskShellProfile } from "./geometry";
import { useGlass } from "./materials";
import type { SwirlMotion } from "./flow";
import type { Quality } from "./quality";

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

// White enamel printing on the cone: approximate graduations (50–200 mL),
// "250 mL ±5%", and a frosted writing patch. The decal is a lathe just
// outside the glass covering the front 120°; text is pre-stretched so it
// keeps its shape on the narrowing cone.
const DECAL_BOTTOM = 0.014;
const DECAL_TOP = 0.108;
const ARC = (Math.PI * 2) / 3;
const outerRadius = (y: number) => 0.0423 + ((0.0178 - 0.0423) * (y - 0.011)) / (0.111 - 0.011);

function markingsTexture(): THREE.CanvasTexture {
  const W = 2048;
  const H = 2048;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);
  const mPerPxY = (DECAL_TOP - DECAL_BOTTOM) / H;
  const pxY = (y: number) => H - ((y - DECAL_BOTTOM) / (DECAL_TOP - DECAL_BOTTOM)) * H; // canvas top = decal top
  const mPerPxX = (y: number) => (ARC * (outerRadius(y) + 0.0003)) / W;
  const pxX = (meters: number, y: number) => meters / mPerPxX(y); // world width → px at height y
  const cx = W / 2;
  ctx.fillStyle = "rgba(250, 250, 248, 1)";
  ctx.strokeStyle = "rgba(250, 250, 248, 1)";

  const text = (s: string, x: number, y: number, sizeM: number, weight = 600, align: CanvasTextAlign = "left") => {
    const sizePx = sizeM / mPerPxY;
    ctx.save();
    ctx.translate(x, pxY(y));
    ctx.scale(mPerPxY / mPerPxX(y), 1);
    ctx.font = `${weight} ${sizePx}px ui-sans-serif, system-ui, Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(s, 0, 0);
    ctx.restore();
  };

  // Graduations: a line and its number for each mark (left of center).
  for (const mL of [50, 100, 150, 200]) {
    const y = TILE_TOP * 0 + flaskLiquidTop(mL); // height above the tile (same frame as the decal)
    const len = pxX(0.012, y);
    const thick = 0.0006 / mPerPxY;
    const right = cx - pxX(0.004, y);
    ctx.fillRect(right - len, pxY(y) - thick / 2, len, thick);
    text(String(mL), right - len - pxX(0.0025, y), y, 0.0042, 600, "right");
  }
  // Capacity and tolerance (right of center).
  text("250 mL", cx + pxX(0.004, 0.07), 0.07, 0.0068, 700);
  text("±5%", cx + pxX(0.004, 0.06), 0.06, 0.0042, 600);
  text("APPROX. VOL.", cx + pxX(0.004, 0.0525), 0.0525, 0.0028, 600);
  // Frosted writing patch (lower right).
  const py0 = 0.022;
  const py1 = 0.038;
  ctx.fillStyle = "rgba(250, 250, 248, 0.82)";
  ctx.beginPath();
  const left = cx + pxX(0.004, py0);
  ctx.moveTo(left, pxY(py1));
  ctx.lineTo(left + pxX(0.03, py1), pxY(py1));
  ctx.lineTo(left + pxX(0.03, py0), pxY(py0));
  ctx.lineTo(left, pxY(py0));
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function Flask({
  volumeML,
  color,
  quality,
  onView,
  motion,
}: {
  volumeML: number;
  color: RGBA | null;
  quality: Quality;
  onView: (v: View) => void;
  /** Swirling moves the flask in small circles on the tile. */
  motion: SwirlMotion;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    group.current.position.set(motion.x, TILE_TOP, motion.z);
    // A slight tilt in the direction of travel.
    group.current.rotation.set(motion.z * 3, 0, -motion.x * 3);
  });
  const glass = useGlass(quality, 0.003);
  const shell = useMemo(() => v2(flaskShellProfile()), []);
  const top = flaskLiquidTop(volumeML);
  const liquid = useMemo(() => v2(flaskLiquidProfile(top)), [top]);
  const markings = useMemo(() => markingsTexture(), []);
  useEffect(() => () => markings.dispose(), [markings]);
  const decal = useMemo(
    () =>
      v2([
        [outerRadius(DECAL_BOTTOM) + 0.0003, DECAL_BOTTOM],
        [outerRadius(DECAL_TOP) + 0.0003, DECAL_TOP],
      ]),
    [],
  );

  // Colorless: a faint watery tint. With an indicator, blend toward its color.
  const a = color?.a ?? 0;
  const k = Math.min(1, a * 1.15);
  const tint = new THREE.Color(
    `rgb(${Math.round(235 + ((color?.r ?? 235) - 235) * k)}, ${Math.round(243 + ((color?.g ?? 243) - 243) * k)}, ${Math.round(
      250 + ((color?.b ?? 250) - 250) * k,
    )})`,
  );
  const rTop = Math.max(0, flaskInnerRadius(top) - 0.0004);

  return (
    <group
      ref={group}
      name="flask"
      position={[0, TILE_TOP, 0]}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 5) return; // a drag to look around, not a click
        onView("flask");
      }}
      {...hoverCursor()}
    >
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 72]} />
        <meshPhysicalMaterial color={tint} transparent opacity={0.2 + 0.55 * a} roughness={0.04} clearcoat={1} depthWrite={false} />
      </mesh>
      {/* The liquid's edge against the glass */}
      <mesh position={[0, top, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
        <torusGeometry args={[rTop, 0.0006, 8, 96]} />
        <meshBasicMaterial color="#7d93a3" transparent opacity={0.65} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 96]} />
      </mesh>
      {/* White enamel printing (front) */}
      <mesh>
        <latheGeometry args={[decal, 64, -ARC / 2, ARC]} />
        <meshStandardMaterial map={markings} alphaTest={0.4} roughness={0.55} side={THREE.FrontSide} />
      </mesh>
    </group>
  );
}
