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
import type { SetupLayout } from "./setup-props";

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

// White enamel printing on the cone: approximate graduations (50–200 mL),
// "250 mL ±5%", and a frosted writing patch. The decal is a lathe just
// outside the glass covering the front 160°; text is pre-stretched so it
// keeps its shape on the narrowing cone.
const DECAL_BOTTOM = 0.007; // low enough for the 50 mL line, just above the heel
const DECAL_TOP = 0.108;
// Wide enough that "250 mL" fits where the cone is narrow.
const ARC = (Math.PI * 8) / 9;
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

  // White enamel with a dark edge, so it reads on light (the tile) and dark backgrounds.
  const text = (s: string, x: number, y: number, sizeM: number, weight = 700, align: CanvasTextAlign = "left") => {
    const sizePx = sizeM / mPerPxY;
    ctx.save();
    ctx.translate(x, pxY(y));
    ctx.scale(mPerPxY / mPerPxX(y), 1);
    ctx.font = `${weight} ${sizePx}px ui-sans-serif, system-ui, Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = sizePx * 0.16;
    ctx.strokeStyle = "rgba(30, 40, 50, 0.8)";
    ctx.strokeText(s, 0, 0);
    ctx.fillStyle = "rgba(252, 252, 250, 1)";
    ctx.fillText(s, 0, 0);
    ctx.restore();
  };

  // Graduations: a line and its number for each mark (left of center).
  for (const mL of [50, 100, 150, 200]) {
    const y = TILE_TOP * 0 + flaskLiquidTop(mL); // height above the tile (same frame as the decal)
    const len = pxX(0.014, y);
    const thick = 0.0009 / mPerPxY;
    const right = cx - pxX(0.004, y);
    const edge = Math.max(3, thick * 0.3);
    ctx.fillStyle = "rgba(30, 40, 50, 0.75)";
    ctx.fillRect(right - len - edge, pxY(y) - thick / 2 - edge, len + 2 * edge, thick + 2 * edge);
    ctx.fillStyle = "rgba(252, 252, 250, 1)";
    ctx.fillRect(right - len, pxY(y) - thick / 2, len, thick);
    text(String(mL), right - len - pxX(0.0025, y), y, 0.0058, 700, "right");
  }
  // Capacity and tolerance (right of center).
  text("250 mL", cx + pxX(0.003, 0.072), 0.072, 0.0082, 800);
  text("±5%", cx + pxX(0.004, 0.0595), 0.0595, 0.0055, 700);
  text("APPROX. VOL.", cx + pxX(0.004, 0.05), 0.05, 0.0034, 700);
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

/** A soft radial falloff for the colored glow under the flask. */
function glowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,0.7)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Flask({
  volumeML,
  color,
  quality,
  onView,
  motion,
  layout,
}: {
  /** Where the flask stands (beside the stand until its sample is in, then under the burette). */
  layout: SetupLayout;
  volumeML: number;
  color: RGBA | null;
  quality: Quality;
  onView: (v: View) => void;
  /** Swirling moves the flask in small circles on the tile. */
  motion: SwirlMotion;
}) {
  const group = useRef<THREE.Group>(null);
  const surfaceMesh = useRef<THREE.Mesh>(null);
  const topRef = useRef(0);
  const rTopRef = useRef(0);
  useFrame(() => {
    if (group.current) {
      group.current.position.set(layout.flask.x + motion.x, layout.flask.y, layout.flask.z + motion.z);
      // A slight tilt in the direction of travel.
      group.current.rotation.set(motion.z * 3, 0, -motion.x * 3);
    }
    const s = surfaceMesh.current;
    if (s) {
      // Swirling pulls a whirlpool into the surface and tips it toward the motion.
      const dip = 0.00035 + motion.amp * 0.007;
      s.position.y = topRef.current + 0.0011;
      s.scale.set(rTopRef.current, dip, rTopRef.current);
      s.rotation.set(-motion.z * 5, 0, motion.x * 5);
    }
  });
  // Thinner optical path than the other glassware: a softer inner edge.
  const glass = useGlass(quality, 0.0016);
  const shell = useMemo(() => v2(flaskShellProfile()), []);
  const top = flaskLiquidTop(volumeML);
  const liquid = useMemo(() => v2(flaskLiquidProfile(top, 0.0003, false)), [top]);
  // Unit liquid surface: rim at 0, center at −1 (scaled each frame for the whirlpool).
  const surface = useMemo(() => v2(Array.from({ length: 17 }, (_, i) => {
    const r = 1 - i / 16;
    return [r, -(1 - r * r)] as [number, number];
  })), []);
  const glow = useMemo(() => glowTexture(), []);
  useEffect(() => () => glow.dispose(), [glow]);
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

  // Colorless: a faint blue-gray, like water. With an indicator, blend toward its color.
  const a = color?.a ?? 0;
  const k = Math.min(1, a * 1.15);
  const base = { r: 214, g: 230, b: 242 };
  const tint = new THREE.Color(
    `rgb(${Math.round(base.r + ((color?.r ?? base.r) - base.r) * k)}, ${Math.round(base.g + ((color?.g ?? base.g) - base.g) * k)}, ${Math.round(
      base.b + ((color?.b ?? base.b) - base.b) * k,
    )})`,
  );
  const rTop = Math.max(0, flaskInnerRadius(top) - 0.0004);
  useEffect(() => {
    topRef.current = top;
    rTopRef.current = rTop;
  }, [top, rTop]);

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
      {/* Liquid body (open-topped; both sides drawn, so deeper looks richer). None until the sample is in. */}
      <group visible={volumeML > 0.5}>
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 72]} />
        <meshPhysicalMaterial color={tint} transparent opacity={0.16 + 0.5 * a} roughness={0.05} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* Surface: glossy, catches reflections, dips into a whirlpool when swirled */}
      <mesh ref={surfaceMesh} renderOrder={2}>
        <latheGeometry args={[surface, 72]} />
        <meshPhysicalMaterial
          color={tint}
          transparent
          opacity={0.32 + 0.45 * a}
          roughness={0.02}
          clearcoat={1}
          clearcoatRoughness={0.02}
          envMapIntensity={1.7}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {/* Colored light through the liquid, glowing on the white tile */}
      {a > 0.05 && (
        <mesh position={[0, 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
          <circleGeometry args={[0.075, 48]} />
          <meshBasicMaterial map={glow} color={tint} transparent opacity={0.45 * a} depthWrite={false} />
        </mesh>
      )}
      {/* The liquid's edge against the glass */}
      <mesh position={[0, top, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
        <torusGeometry args={[rTop, 0.0006, 8, 96]} />
        <meshBasicMaterial color="#7d93a3" transparent opacity={0.65} depthWrite={false} />
      </mesh>
      </group>
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 96]} />
      </mesh>
      {/* White enamel printing (front). Transparent, so the glass's refraction
          pass doesn't also capture it and show a shifted second copy; it still
          writes depth (clear pixels discarded), so depth of field keeps it sharp. */}
      <mesh renderOrder={3}>
        <latheGeometry args={[decal, 64, -ARC / 2, ARC]} />
        <meshStandardMaterial map={markings} transparent alphaTest={0.05} roughness={0.55} side={THREE.FrontSide} />
      </mesh>
    </group>
  );
}
