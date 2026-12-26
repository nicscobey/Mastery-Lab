"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { DROPPER_OVER, INDICATOR_DROPS, actionElapsed, shownAction, type HandAction } from "./hand-actions";
import { TILE_TOP, flaskInnerRadius } from "./geometry";
import type { Live } from "../shell/live-store";

// The two drops of indicator: each swells at the dropper's tip as the bulb is
// squeezed, falls into the flask, and lands with a small splash and rings that
// spread to the glass, dark enough to see on a clear, pale liquid.

/** The solutions' own colors, as they are in their bottles. */
const SOLUTION: Record<IndicatorId, string> = { phenolphthalein: "#f2f8ff", bromothymol_blue: "#2f8f7a", methyl_orange: "#f08a24" };
const RADIUS = 0.0032;
/** Seconds a drop takes to swell before it lets go, its splash to hop up and fall back, and its rings to die away. */
const SWELL = 0.16;
const SPLASH = 0.26;
const RIPPLE = 1.1;
/** The second ring follows the first by this share of RIPPLE. */
const RINGS = [0, 0.18];

export function IndicatorDrops({ action, live }: { action: HandAction | null; /** The height of the liquid they fall into. */ live: Live<{ surfaceY: number }> }) {
  const drops = useRef<(THREE.Mesh | null)[]>([]);
  const splashes = useRef<(THREE.Mesh | null)[]>([]);
  const ripples = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const shown = shownAction(action);
    const t = shown?.kind === "indicator" ? actionElapsed(shown, performance.now()) : -1;
    const top = DROPPER_OVER.y - RADIUS;
    const surface = live.get().surfaceY;
    const falls = Math.sqrt((2 * Math.max(0, top - surface)) / 9.8);
    // The rings spread no further than the glass.
    const widest = Math.max(0.01, flaskInnerRadius(surface - TILE_TOP) - Math.hypot(DROPPER_OVER.x, DROPPER_OVER.z) - 0.001);
    const color = SOLUTION[shown?.indicator ?? "phenolphthalein"];
    INDICATOR_DROPS.forEach((at, i) => {
      const since = t - at;
      const landed = since - falls;
      const drop = drops.current[i];
      if (drop) {
        drop.visible = t >= 0 && since > -SWELL && since < falls;
        const size = Math.min(1, 1 + since / SWELL);
        const fallen = Math.max(0, since);
        drop.position.set(DROPPER_OVER.x, top + RADIUS * (1 - size) - 4.9 * fallen * fallen, DROPPER_OVER.z);
        drop.scale.set(size, size * (1 + Math.min(0.5, fallen * 2.5)), size);
        (drop.material as THREE.MeshPhysicalMaterial).color.set(color);
      }
      const splash = splashes.current[i];
      if (splash) {
        const k = landed / SPLASH;
        splash.visible = t >= 0 && k > 0 && k < 1;
        splash.position.set(DROPPER_OVER.x, surface + 0.011 * 4 * k * (1 - k), DROPPER_OVER.z);
        splash.scale.set(0.7, 0.7 + 0.8 * (1 - k), 0.7);
        (splash.material as THREE.MeshPhysicalMaterial).color.set(color);
      }
      RINGS.forEach((late, r) => {
        const ripple = ripples.current[i * RINGS.length + r];
        if (!ripple) return;
        const k = landed / RIPPLE - late;
        ripple.visible = t >= 0 && k > 0 && k < 1;
        ripple.position.set(DROPPER_OVER.x, surface + 0.0004, DROPPER_OVER.z);
        // Quick at first, slowing as it dies away.
        ripple.scale.setScalar(0.003 + (widest - 0.003) * (1 - (1 - Math.max(0, k)) ** 2));
        (ripple.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k) * (r ? 0.6 : 1);
      });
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
          <mesh ref={(m) => void (splashes.current[i] = m)} visible={false} renderOrder={6}>
            <sphereGeometry args={[RADIUS, 16, 12]} />
            <meshPhysicalMaterial transparent opacity={0.9} roughness={0} clearcoat={1} depthWrite={false} />
          </mesh>
          {RINGS.map((late, r) => (
            <mesh key={late} ref={(m) => void (ripples.current[i * RINGS.length + r] = m)} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={5}>
              <ringGeometry args={[0.8, 1, 48]} />
              <meshBasicMaterial color="#3f6f9e" transparent opacity={0} depthWrite={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
