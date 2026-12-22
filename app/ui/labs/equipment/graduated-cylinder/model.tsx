"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGlass } from "../../shell/stage/materials";
import { usePick } from "../../shell/pick";
import type { Quality } from "../../shell/stage/quality";
import { CYLINDER_100, cylinderLevelY } from "./index";

// The 100 mL graduated cylinder: glass, a blue plastic hexagonal foot,
// printed markings, and water whose level is the model's (levelML).

const { rInner, rOuter, floorY, foot, topY } = CYLINDER_100;
const SCALE_BOTTOM = cylinderLevelY(0);
const SCALE_TOP = cylinderLevelY(100);
const ARC = 1.1;
/** How far the water climbs the glass: about 2 mm, as in a real 100 mL cylinder. */
const RISE = 0.002;
const rLiq = rInner - 0.0002;

function scaleTexture() {
  const W = 512;
  const H = 4096;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, W, H);
  const pxY = (mL: number) => H - (mL / 100) * (H - 40) - 20;
  ctx.fillStyle = "#14324f";
  ctx.textBaseline = "middle";
  for (let mL = 0; mL <= 100; mL += 1) {
    const major = mL % 10 === 0;
    const mid = mL % 5 === 0;
    const len = major ? 230 : mid ? 160 : 100;
    ctx.fillRect(W / 2 - len / 2, pxY(mL) - 3, len, 6);
    if (major && mL > 0) {
      ctx.font = "700 64px ui-sans-serif, system-ui, Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(String(mL), W / 2 + 125, pxY(mL));
    }
  }
  ctx.font = "800 46px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("mL", W / 2 - 150, pxY(95));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The cylinder with `levelML` (water + samples) showing; `children` sit on its inside floor (the samples). `id`: its pick id (a copy in the hand has its own). */
export function GraduatedCylinder({ levelML, quality, children, id = "cylinder" }: { levelML: number; quality: Quality; children?: React.ReactNode; id?: string }) {
  const glass = useGlass(quality, 0.0015);
  const tex = useMemo(() => scaleTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const waterTop = cylinderLevelY(levelML);
  const hasWater = levelML > 0.05;
  // The surface: flat in the middle, rising RISE at the glass; its lowest point is the level.
  const { water, band } = useMemo(() => {
    const curve = Array.from({ length: 17 }, (_, i) => {
      const r = rLiq * (1 - i / 16);
      return new THREE.Vector2(r, waterTop + RISE * (r / rLiq) ** 4);
    });
    return {
      water: [new THREE.Vector2(0, floorY), new THREE.Vector2(rLiq, floorY), ...curve],
      band: curve.map((v) => new THREE.Vector2(v.x, v.y + 0.00005)),
    };
  }, [waterTop]);
  const shell = useMemo(
    () =>
      [
        [rOuter, foot.h],
        [rOuter, topY - 0.004],
        [rOuter + 0.0022, topY],
        [rInner, topY],
        [rInner, floorY],
        [0, floorY],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  return (
    <group ref={ref} {...pick}>
      <mesh position={[0, foot.h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[foot.r, foot.r, foot.h, 6]} />
        <meshStandardMaterial color="#2f6fd0" roughness={0.45} />
      </mesh>
      {hasWater && (
        <>
          {/* Water whose surface curves up at the glass (a concave meniscus), its bottom at the reading. */}
          <mesh renderOrder={1}>
            <latheGeometry args={[water, 48]} />
            <meshPhysicalMaterial color="#cfe6f5" transparent opacity={0.38} roughness={0.05} depthWrite={false} />
          </mesh>
          {/* Seen at eye level, the curve is a dark band: two layers for weight, as in titration's burette. */}
          <mesh renderOrder={2}>
            <latheGeometry args={[band, 48]} />
            <meshBasicMaterial color="#1d3446" transparent opacity={0.7} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh renderOrder={2} position={[0, -0.0004, 0]}>
            <latheGeometry args={[band, 48]} />
            <meshBasicMaterial color="#1d3446" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          {/* A thin bright rim where the water meets the glass. */}
          <mesh position={[0, waterTop + RISE + 0.0002, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
            <torusGeometry args={[rLiq, 0.0003, 6, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.65} depthWrite={false} />
          </mesh>
        </>
      )}
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 48]} />
      </mesh>
      {/* The printed scale, facing the student (+z). */}
      <mesh position={[0, (SCALE_BOTTOM + SCALE_TOP) / 2, 0]} renderOrder={3}>
        <cylinderGeometry args={[rOuter + 0.0002, rOuter + 0.0002, SCALE_TOP - SCALE_BOTTOM + 0.0008 * 2, 48, 1, true, -ARC / 2, ARC]} />
        <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <group position={[0, floorY, 0]}>{children}</group>
    </group>
  );
}
