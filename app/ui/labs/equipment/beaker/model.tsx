"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGlass } from "../../shell/stage/materials";
import { usePick } from "../../shell/pick";
import { labelTexture } from "../../shell/stage/textures";
import type { Quality } from "../../shell/stage/quality";
import { BEAKER_250, beakerLevelY } from "./index";

const { rOuter, rInner, h, floor } = BEAKER_250;

/** The beaker with `mL` of water (`id`: its pick id, so a lab can have two), and a `label` of two short lines, if it has one. */
export function Beaker({ mL, quality, id = "beaker", label }: { mL: number; quality: Quality; id?: string; label?: readonly [string, string] }) {
  const glass = useGlass(quality, 0.002);
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const shell = useMemo(
    () =>
      [
        [rOuter - 0.002, 0],
        [rOuter, 0.002],
        [rOuter, h - 0.002],
        [rOuter + 0.0025, h],
        [rInner, h],
        [rInner, floor],
        [0, floor],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  const top = beakerLevelY(mL);
  return (
    <group ref={ref} {...pick}>
      {mL > 0.5 && (
        <mesh position={[0, (floor + top) / 2, 0]} renderOrder={1}>
          <cylinderGeometry args={[rInner - 0.0002, rInner - 0.0002, top - floor, 40]} />
          <meshPhysicalMaterial color="#cfe6f5" transparent opacity={0.35} roughness={0.05} depthWrite={false} />
        </mesh>
      )}
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 48]} />
      </mesh>
      {[50, 100, 150, 200].map((v) => (
        <mesh key={v} position={[0, beakerLevelY(v), 0]} renderOrder={2}>
          <cylinderGeometry args={[rOuter + 0.0002, rOuter + 0.0002, 0.0012, 24, 1, true, -0.35, 0.3]} />
          <meshBasicMaterial color="#f8f8f6" />
        </mesh>
      ))}
      {label && <BeakerLabel lines={label} />}
    </group>
  );
}

/** A paper label on the front, right of the markings. */
function BeakerLabel({ lines: [first, second] }: { lines: readonly [string, string] }) {
  const tex = useMemo(
    () => labelTexture([{ text: first, size: 66, weight: 800, color: "#1d4f91" }, { text: second, size: 66, weight: 800, color: "#1d4f91" }], { width: 400, height: 270, background: "#e9f2fb" }),
    [first, second],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={[0, h * 0.42, 0]} renderOrder={3}>
      <cylinderGeometry args={[rOuter + 0.0004, rOuter + 0.0004, 0.024, 32, 1, true, 0.02, 1.0]} />
      <meshStandardMaterial map={tex} roughness={0.8} />
    </mesh>
  );
}
