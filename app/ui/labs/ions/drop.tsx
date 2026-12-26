"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ionText, type IonId, type SolutionId } from "@/lib/labs/ions/chem";
import { drift, ionRadius, ionsFor, settled, type DrawnIon } from "@/lib/labs/ions/drop";
import type { Stage } from "@/lib/labs/ions/stage";
import { reducedMotion } from "../guided/parts";
import { TANK_AT, TANK_SCALE, TANK_SIZE, drawIon, isJoined } from "../guided/things";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HoloParticles, type Mark, type Pen } from "../shell/hologram/particles";
import { HologramTank } from "../shell/hologram/tank";
import { turnWithTable } from "../shell/hologram/turntable";
import { ION_COLORS } from "./places";

// The magnified drop in the hologram table's light (lib/labs/ions/drop.ts
// says where everything is). It turns with the table.

const RING: Mark = { ring: "#ffc93a" };
const v = new THREE.Vector3();

/** `partner`: what will be added next, so the first solution already has the right number of ions. */
export function MagnifiedDrop({ stage, partner }: { stage: Stage; partner: SolutionId | null }) {
  // Pointing out the spectators changes nothing about where the ions are.
  const key = stage.kind === "well" ? `well ${stage.drops.join()}` : `crystal ${stage.id} ${stage.dissolved}`;
  const still = reducedMotion();
  const make = (before: readonly DrawnIon[]) => {
    const ions = ionsFor(stage, partner, before);
    return still ? settled(ions) : ions;
  };
  const [now, setNow] = useState(() => ({ key, ions: make([]) }));
  if (now.key !== key) setNow({ key, ions: make(now.ions) });
  const { ions } = now;
  const turning = useRef<THREE.Group>(null);
  const ids = useMemo(() => [...new Set(ions.map((i) => i.id))], [ions]);
  const marks = useMemo<Mark[]>(() => [RING, ...ids.map((id) => ({ text: ionText(id), color: "#ffffff", halo: "#0b1420" }))], [ids]);
  /** Each one that's just come: where it set off from, and how long ago. */
  const coming = useRef(new Map<number, { from: THREE.Vector3; age: number }>());
  const known = useRef<Set<number> | null>(null);

  useFrame(({ clock }, dt) => {
    const g = turning.current;
    if (!g) return;
    turnWithTable(g, still ? 0 : Math.sin(clock.elapsedTime * 0.4) * 0.1);
    if (still) return;
    const d = Math.min(dt, 0.05);
    drift(ions, d);
    // New ions come out of the bottle that was let go over the light.
    const at = hands.dropped?.at;
    if (at) {
      g.updateMatrixWorld();
      g.worldToLocal(v.copy(at));
      for (const i of ions) if (known.current && !known.current.has(i.key)) coming.current.set(i.key, { from: v.clone(), age: 0 });
      hands.dropped = null;
    }
    known.current = new Set(ions.map((i) => i.key));
    for (const c of coming.current.values()) c.age += d;
  });
  const draw = (pen: Pen) => {
    for (const i of ions) {
      let { x, y, z } = i;
      const c = coming.current.get(i.key);
      if (c && c.age < 0.8) {
        const t = c.age / 0.8;
        v.set(x, y, z).lerp(c.from, 1 - t * t * (3 - 2 * t));
        ({ x, y, z } = v);
      }
      const r = ionRadius(i.id);
      drawIon(pen, i.id, x, y, z, r, ION_COLORS[i.id as IonId]);
      pen.mark(1 + ids.indexOf(i.id), x, y, z, r * (isJoined(i.id) ? 1.35 : 1.5), r * 1.35);
      if (stage.kind === "well" && stage.lit && i.spectator) pen.mark(0, x, y, z, r * 2.9, r * 0.6);
    }
  };
  return (
    <group position={[TANK_AT.x, TANK_AT.y, TANK_AT.z - PROJECTOR.z]}>
      <HologramTank {...TANK_SIZE} />
      <group ref={turning} scale={TANK_SCALE}>
        <HoloParticles key={ids.join()} marks={marks} max={120} draw={draw} />
      </group>
    </group>
  );
}
