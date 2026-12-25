"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../../shell/pick";
import { labelTexture } from "../../shell/stage/textures";
import { isRich, type Quality } from "../../shell/stage/quality";
import { WASH_BOTTLE } from "./index";

const { r, h, capH } = WASH_BOTTLE;

/** A soft plastic wash bottle with a bent nozzle (`id`: its pick id; a copy in the hand has its own). */
export function WashBottle({ quality, id = "wash-bottle" }: { quality: Quality; id?: string }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const body = useMemo(
    () =>
      [
        [0, 0],
        [r - 0.003, 0],
        [r, 0.004],
        [r, h * 0.78],
        [r * 0.62, h * 0.97],
        [r * 0.45, h],
        [0, h],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  const nozzle = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, h + capH, 0),
      new THREE.Vector3(0, h + capH + 0.045, 0.004),
      new THREE.Vector3(0, h + capH + 0.055, 0.025),
      new THREE.Vector3(0, h + capH + 0.035, 0.055),
    ]);
    return new THREE.TubeGeometry(curve, 24, 0.0028, 10, false);
  }, []);
  const label = useMemo(
    () => labelTexture([{ text: "DISTILLED", size: 58, weight: 800, color: "#1d4f91" }, { text: "WATER", size: 58, weight: 800, color: "#1d4f91" }], { width: 440, height: 252, background: "#e9f2fb" }),
    [],
  );
  useEffect(() => () => label.dispose(), [label]);
  return (
    <group ref={ref} {...pick}>
      <mesh castShadow>
        <latheGeometry args={[body, 40]} />
        {/* Any `transmission` makes the graphics card draw the whole room a second time, so "low" has none (docs/review/density-speed.md). */}
        {isRich(quality) ? (
          <meshPhysicalMaterial key="rich" color="#f2f5f4" roughness={0.55} transmission={0.25} thickness={0.004} />
        ) : (
          <meshPhysicalMaterial key="low" color="#f2f5f4" roughness={0.55} />
        )}
      </mesh>
      <mesh position={[0, h + capH / 2, 0]} castShadow>
        <cylinderGeometry args={[r * 0.42, r * 0.45, capH, 24]} />
        <meshStandardMaterial color="#1f7a4d" roughness={0.5} />
      </mesh>
      <mesh geometry={nozzle} castShadow>
        <meshStandardMaterial color="#e8ece9" roughness={0.5} />
      </mesh>
      {/* The label, a quarter turn from the nozzle, so it faces the student as the bottle stands. */}
      <mesh position={[0, h * 0.45, 0]}>
        <cylinderGeometry args={[r + 0.0004, r + 0.0004, 0.035, 40, 1, true, 0.9 - 0.95, 1.9]} />
        <meshStandardMaterial map={label} roughness={0.7} />
      </mesh>
    </group>
  );
}
