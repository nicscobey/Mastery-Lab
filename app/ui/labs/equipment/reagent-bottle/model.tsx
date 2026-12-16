"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGlass } from "../../shell/stage/materials";
import type { Quality } from "../../shell/stage/quality";
import { labelTexture } from "../../shell/stage/textures";

// A glass reagent bottle (the NaOH and the unknown HCl): one model, on the
// bench and in the hand (equipment/reagent-bottle/index.ts).

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

export function bottleProfile(h: number, r: number): [number, number][] {
  // No outer bottom disk: the glass is double-sided and drawn without depth,
  // so a bottom under the walls blends with them in triangle order (a
  // shimmering pinwheel). The liquid inside shows where the floor is.
  return [
    [r - 0.003, 0],
    [r, 0.004],
    [r, h * 0.74],
    [r * 0.82, h * 0.84],
    [r * 0.42, h * 0.92],
    [r * 0.42, h],
    [0, h],
  ];
}

export { REAGENT_BOTTLE } from "./index";

/** A glass reagent bottle with a screw cap and a label (`open`: cap off). */
export function ReagentBottle({ x, z, label, cap, quality, open = false }: { x: number; z: number; label: [string, string]; cap: string; quality: Quality; open?: boolean }) {
  const glass = useGlass(quality, 0.004);
  const h = 0.17;
  const r = 0.042;
  const profile = useMemo(() => v2(bottleProfile(h, r)), []);
  const liquid = useMemo(() => v2([[0, 0.004], [r - 0.003, 0.004], [r - 0.003, h * 0.6], [0, h * 0.6]]), []);
  const tex = useMemo(
    () => labelTexture([{ text: label[0], size: 64, weight: 700, color: "#003260" }, { text: label[1], size: 72, weight: 800, color: "#003260" }], { width: 512, height: 300 }),
    [label],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[x, 0, z]}>
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 32]} />
        <meshPhysicalMaterial color="#e8f1f8" transparent opacity={0.25} roughness={0.05} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[profile, 48]} />
      </mesh>
      <mesh position={[0, h + 0.012, 0]} castShadow visible={!open}>
        <cylinderGeometry args={[r * 0.5, r * 0.5, 0.026, 32]} />
        <meshStandardMaterial color={cap} roughness={0.45} />
      </mesh>
      <mesh position={[0, h * 0.4, 0]}>
        <cylinderGeometry args={[r + 0.0006, r + 0.0006, h * 0.36, 48, 1, true, -0.8, 1.6]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
    </group>
  );
}
