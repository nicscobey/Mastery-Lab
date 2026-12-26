"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { elementOf, ion, type ElementId, type PartId } from "@/lib/labs/metals/chem";
import type { Stage } from "@/lib/labs/metals/stage";
import { RADIUS, ZONE, crossing, settled, step, viewOf, type Particle, type Trade } from "@/lib/labs/metals/surface";
import { OXYGEN } from "../ions/places";
import { reducedMotion } from "../guided/parts";
import { hands } from "../shell/hologram/hands";
import { HOLO, beamMaterial, setLight, useMade } from "../shell/hologram/light";
import { PROJECTOR } from "../shell/hologram/layout";
import { HoloParticles, type Mark, type Pen } from "../shell/hologram/particles";
import { turnWithTable } from "../shell/hologram/turntable";
import { SCALE, SURFACE_AT, atomColor, ionColor } from "./places";

// The magnified surface of the metal in the hologram table's light
// (lib/labs/metals/surface.ts says where everything is). It turns with the
// table.

const E_COLOR = "#ffc93a";
const E_SIZE = 0.0105;
/** Seconds for the metal's atoms to fly from the student's hand to their places. */
const GATHER = 0.75;
/** Four corners of a tetrahedron, one straight up; and three round a middle. */
const SULFATE = [[0, 1, 0], [0.94, -0.33, 0], [-0.47, -0.33, 0.82], [-0.47, -0.33, -0.82]];
const NITRATE = [[0, 1, 0], [0.87, -0.5, 0], [-0.87, -0.5, 0]];

const from = new THREE.Vector3();
const ease = (t: number) => t * t * (3 - 2 * t);

/** Give it a new `key` for a new stage. `start`: where the metal comes from, if it was clicked and not dragged. `onAlong`: how far the reaction is (0 to 1), as it moves on. */
export function MagnifiedSurface({ stage, start, onAlong }: { stage: Stage; start: THREE.Vector3 | null; onAlong: (along: number) => void }) {
  const turning = useRef<THREE.Group>(null);
  const [run] = useState(() => {
    const still = reducedMotion();
    const view = viewOf(stage);
    const ids = [...new Set(view.particles.map((p) => p.id))];
    const charges = (id: PartId) => id === "SO4" || id === "NO3";
    // Each can turn up both ways: as an atom (dark on pale) and as an ion (white on deep).
    const marks: Mark[] = [{ text: "e⁻", color: "#16202b" }];
    const markOf = new Map<string, number>();
    for (const id of ids)
      for (const charged of charges(id) ? [true] : [true, false]) {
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
      ball(pen, p, x, y, z, size);
      pen.mark(run.markOf.get(`${p.id} ${p.charged}`)!, x, y, z, RADIUS * (p.id === "SO4" || p.id === "NO3" ? 1.35 : 1.5) * size, RADIUS * 1.35 * size);
    });
    for (const t of view.trades) electrons(pen, view.particles, t, crossing(view, t));
  };
  return (
    <group position={[SURFACE_AT.x, SURFACE_AT.y, SURFACE_AT.z - PROJECTOR.z]}>
      <Tank />
      <group ref={turning} scale={SCALE}>
        <HoloParticles marks={run.marks} max={140} draw={draw} />
      </group>
    </group>
  );
}

function ball(pen: Pen, p: Particle, x: number, y: number, z: number, size: number) {
  const r = RADIUS * size;
  if (p.id !== "SO4" && p.id !== "NO3") return pen.ball(x, y, z, r * 0.96, p.charged ? ionColor(p.id) : atomColor(p.id as ElementId));
  pen.ball(x, y, z, r * 0.6, ionColor(p.id));
  for (const [ox, oy, oz] of p.id === "SO4" ? SULFATE : NITRATE) pen.ball(x + ox * r * 0.62, y + oy * r * 0.62, z + oz * r * 0.62, r * 0.46, OXYGEN);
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

/** The solution's edge, faint; it lights up when something's held over it. */
function Tank() {
  const made = useMade(() => {
    const r = ZONE.r * SCALE;
    const tall = (ZONE.top - ZONE.bottom) * SCALE;
    return {
      wall: new THREE.CylinderGeometry(r, r, tall, 72, 1, true),
      light: beamMaterial(
        "",
        `uniform vec3 uColor;\nuniform float uStrength;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
          float ends = smoothstep(0.03, 0.0, min(vUv.y, 1.0 - vUv.y));
          gl_FragColor = vec4(uColor * (rim * 0.3 + ends * 0.5) * (0.35 + uStrength) * uPower, 1.0);
          //finish
        }`,
        { uColor: { value: new THREE.Color(HOLO.light) }, uStrength: { value: 0 } },
        THREE.DoubleSide,
      ),
    };
  });
  const glow = useRef(0);
  useFrame((_, dt) => {
    const held = hands.held?.moved;
    hands.live.current = held ? (hands.over ? 1 : 0.5) : 0;
    glow.current += (hands.live.current - glow.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 12));
    setLight(made.light, "uStrength", glow.current);
  });
  return <mesh geometry={made.wall} material={made.light} renderOrder={3} raycast={() => null} />;
}
