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
          <mesh position={[0, (floorY + waterTop) / 2, 0]} renderOrder={1}>
            <cylinderGeometry args={[rInner - 0.0002, rInner - 0.0002, waterTop - floorY, 40]} />
            <meshPhysicalMaterial color="#cfe6f5" transparent opacity={0.38} roughness={0.05} depthWrite={false} />
          </mesh>
          {/* The meniscus: a thin dark curve where the surface meets the glass. */}
          <mesh position={[0, waterTop, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
            <ringGeometry args={[rInner - 0.0035, rInner - 0.0002, 40]} />
            <meshBasicMaterial color="#5b7f99" transparent opacity={0.55} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, waterTop + 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
            <ringGeometry args={[rInner - 0.0014, rInner - 0.0002, 40]} />
            <meshBasicMaterial color="#cfe6f5" transparent opacity={0.6} depthWrite={false} side={THREE.DoubleSide} />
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
