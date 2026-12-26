"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { DROPPER_OVER, INDICATOR_DROPS, actionElapsed, shownAction, type HandAction } from "./hand-actions";
import type { Live } from "../shell/live-store";

// The two drops of indicator: each swells at the dropper's tip as the bulb is
// squeezed, falls into the flask, and leaves a ripple where it lands.

/** The solutions' own colors, as they are in their bottles. */
const SOLUTION: Record<IndicatorId, string> = { phenolphthalein: "#f2f8ff", bromothymol_blue: "#2f8f7a", methyl_orange: "#f08a24" };
const RADIUS = 0.0032;
/** Seconds a drop takes to swell before it lets go, and its ripple to die away. */
const SWELL = 0.16;
const RIPPLE = 0.7;

export function IndicatorDrops({ action, live }: { action: HandAction | null; /** The height of the liquid they fall into. */ live: Live<{ surfaceY: number }> }) {
  const drops = useRef<(THREE.Mesh | null)[]>([]);
  const ripples = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const shown = shownAction(action);
    const t = shown?.kind === "indicator" ? actionElapsed(shown, performance.now()) : -1;
    const top = DROPPER_OVER.y - RADIUS;
    const surface = live.get().surfaceY;
    const falls = Math.sqrt((2 * Math.max(0, top - surface)) / 9.8);
    INDICATOR_DROPS.forEach((at, i) => {
      const since = t - at;
      const drop = drops.current[i];
      if (drop) {
        drop.visible = t >= 0 && since > -SWELL && since < falls;
        const size = Math.min(1, 1 + since / SWELL);
        const fallen = Math.max(0, since);
        drop.position.set(DROPPER_OVER.x, top + RADIUS * (1 - size) - 4.9 * fallen * fallen, DROPPER_OVER.z);
        drop.scale.set(size, size * (1 + Math.min(0.5, fallen * 2.5)), size);
        (drop.material as THREE.MeshPhysicalMaterial).color.set(SOLUTION[shown?.indicator ?? "phenolphthalein"]);
      }
      const ripple = ripples.current[i];
      if (ripple) {
        const k = (since - falls) / RIPPLE;
        ripple.visible = t >= 0 && k > 0 && k < 1;
        ripple.position.set(DROPPER_OVER.x, surface + 0.0003, DROPPER_OVER.z);
        ripple.scale.setScalar(0.003 + Math.max(0, k) * 0.02);
        (ripple.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - k);
      }
    });
  });
  return (
    <group>
      {INDICATOR_DROPS.map((at, i) => (
        <group key={at}>
          <mesh ref={(m) => void (drops.current[i] = m)} visible={false} renderOrder={4}>
            <sphereGeometry args={[RADIUS, 16, 12]} />
            <meshPhysicalMaterial transparent opacity={0.9} roughness={0} clearcoat={1} depthWrite={false} />
          </mesh>
          <mesh ref={(m) => void (ripples.current[i] = m)} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={5}>
            <ringGeometry args={[0.82, 1, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
