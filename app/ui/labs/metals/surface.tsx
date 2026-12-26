"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { elementOf, ion, type ElementId } from "@/lib/labs/metals/chem";
import type { Stage } from "@/lib/labs/metals/stage";
import { RADIUS, crossing, settled, step, viewOf, type Particle, type Trade } from "@/lib/labs/metals/surface";
import { reducedMotion } from "../guided/parts";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HoloParticles, type Mark, type Pen } from "../shell/hologram/particles";
import { HologramTank } from "../shell/hologram/tank";
import { turnWithTable } from "../shell/hologram/turntable";
import { TANK_AT, TANK_SCALE, TANK_SIZE, drawIon, isJoined } from "../guided/things";
import { atomColor, ionColor } from "./places";

// The magnified surface of the metal in the hologram table's light
// (lib/labs/metals/surface.ts says where everything is). It turns with the
// table.

const E_COLOR = "#ffc93a";
const E_SIZE = 0.0105;
/** Seconds for the metal's atoms to fly from the student's hand to their places. */
const GATHER = 0.75;
const from = new THREE.Vector3();
const ease = (t: number) => t * t * (3 - 2 * t);

/** Give it a new `key` for a new stage. `start`: where the metal comes from, if it was clicked and not dragged. `onAlong`: how far the reaction is (0 to 1), as it moves on. */
export function MagnifiedSurface({ stage, start, onAlong }: { stage: Stage; start: THREE.Vector3 | null; onAlong: (along: number) => void }) {
  const turning = useRef<THREE.Group>(null);
  const [run] = useState(() => {
    const still = reducedMotion();
    const view = viewOf(stage);
    const ids = [...new Set(view.particles.map((p) => p.id))];
    // Each can turn up both ways: as an atom (dark on pale) and as an ion (white on deep).
    const marks: Mark[] = [{ text: "e⁻", color: "#16202b" }];
    const markOf = new Map<string, number>();
    for (const id of ids)
      for (const charged of isJoined(id) ? [true] : [true, false]) {
        markOf.set(`${id} ${charged}`, marks.length);
        marks.push(charged ? { text: ion(id), color: "#ffffff", halo: "#0b1420" } : { text: elementOf(id as ElementId).symbol, color: "#0b1420", halo: "#ffffff" });
      }
    return { still, view: still ? settled(view) : view, marks, markOf };
  });
  /** Seconds since it was put in, and where it came from. */
  const age = useRef(0);
  const hand = useRef<THREE.Vector3 | null>(null);
  const told = useRef(-1);

  useFrame(({ clock }, dt) => {
    const g = turning.current;
    if (!g) return;
    turnWithTable(g, run.still ? 0 : Math.sin(clock.elapsedTime * 0.4) * 0.1);
    const d = Math.min(dt, 0.05);
    if (age.current === 0) {
      const at = hands.dropped?.at ?? start;
      hands.dropped = null;
      g.updateMatrixWorld();
      hand.current = at && !run.still ? g.worldToLocal(at.clone()) : null;
    }
    age.current += d;
    if (!run.still && age.current > GATHER) step(run.view, d);
    const done = run.view.trades.filter((t) => t.done).length;
    const along = run.view.trades.length ? done / run.view.trades.length : 0;
    if (along !== told.current) {
      told.current = along;
      onAlong(along);
    }
  });

  const draw = (pen: Pen) => {
    const { view } = run;
    const coming = age.current < GATHER ? hand.current : null;
    const metal = stage.element;
    view.particles.forEach((p, i) => {
      let { x, y, z } = p;
      let size = 1;
      if (coming && p.id === metal) {
        // One after another, out of what was in the hand.
        const t = ease(Math.min(1, Math.max(0, (age.current / GATHER) * 1.6 - (i % 12) * 0.05)));
        from.copy(coming).lerp(from.clone().set(x, y, z), t);
        ({ x, y, z } = from);
        size = 0.35 + 0.65 * t;
      }
      drawIon(pen, p.id, x, y, z, RADIUS * size, p.charged ? ionColor(p.id) : atomColor(p.id as ElementId));
      pen.mark(run.markOf.get(`${p.id} ${p.charged}`)!, x, y, z, RADIUS * (isJoined(p.id) ? 1.35 : 1.5) * size, RADIUS * 1.35 * size);
    });
    for (const t of view.trades) electrons(pen, view.particles, t, crossing(view, t));
  };
  return (
    <group position={[TANK_AT.x, TANK_AT.y, TANK_AT.z - PROJECTOR.z]}>
      <HologramTank {...TANK_SIZE} />
      <group ref={turning} scale={TANK_SCALE}>
        <HoloParticles marks={run.marks} max={140} draw={draw} />
      </group>
    </group>
  );
}

/** The electrons of one trade, on their way across, nearer the student than the atoms. */
function electrons(pen: Pen, all: readonly Particle[], trade: Trade, along: number | null) {
  if (along === null) return;
  const total = trade.givers.length * trade.gives;
  const at = (key: number) => all.find((p) => p.key === key)!;
  const k = ease(along);
  for (let i = 0; i < total; i += 1) {
    const a = at(trade.givers[Math.floor(i / trade.gives)]);
    const b = at(trade.takers[Math.floor((i * trade.takers.length) / total)]);
    const side = i % 2 ? -1 : 1;
    const x = a.x + (b.x - a.x) * k;
    const y = a.y + (b.y - a.y) * k + side * (0.008 + Math.sin(k * Math.PI) * 0.024);
    const z = a.z + (b.z - a.z) * k + RADIUS * 1.6;
    pen.ball(x, y, z, E_SIZE, E_COLOR);
    pen.mark(0, x, y, z, 0.021, 0.013);
  }
}
