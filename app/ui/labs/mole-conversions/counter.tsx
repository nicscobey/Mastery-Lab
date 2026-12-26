"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { molesOf, particlesOf, sci, three, SUBSTANCES, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { reducedMotion } from "../guided/parts";
import { TANK_AT } from "../guided/things";
import { HOLO, useMade } from "../shell/hologram/light";
import { PROJECTOR } from "../shell/hologram/places";
import { HoloParticles, type Pen } from "../shell/hologram/particles";
import type { Readout } from "../shell/hologram/readouts";
import { glassMaterial } from "../shell/hologram/tank";
import { turnWithTable } from "../shell/hologram/turntable";
import { HoloWords } from "../shell/hologram/words";
import { PAN } from "./places";

// The particle counter: what's in the boat, as particles in the light. Each
// one drawn stands for about 10²² of them, and each box holds one mole, 60 of
// those. It isn't a real instrument, and Salty says so.

export const DOTS_PER_MOLE = 60;
export type CounterShows = { of: SubstanceId; grams: number } | "empty" | "off";

/** A box: this many across, deep and up, each this far from the next. */
const N = { x: 5, z: 3, y: 4 };
const STEP = 0.039;
const SIZE = [N.x * STEP + 0.01, N.y * STEP + 0.01, N.z * STEP + 0.01] as const;
const BOX_X = [-0.11, 0.11];

const RED = "#e0453a";
const WHITE = "#f3f5f7";
const GRAY = "#7a8896";
const VIOLET = "#a77be8";
const GREEN = "#4fc15a";
type Piece = readonly [x: number, y: number, z: number, r: number, color: string];
/** One representative particle: each ball is an atom or ion. In units of its own size. */
const PARTICLES: Record<SubstanceId, readonly Piece[]> = {
  al: [[0, 0, 0, 0.72, "#b9c4cf"]],
  cu: [[0, 0, 0, 0.72, "#d98247"]],
  nacl: [[-0.42, 0, 0, 0.44, VIOLET], [0.36, 0, 0, 0.6, GREEN]],
  water: [[0, 0.12, 0, 0.58, RED], [-0.52, -0.4, 0.1, 0.36, WHITE], [0.52, -0.4, 0.1, 0.36, WHITE]],
  nahco3: [[0.18, 0, 0, 0.32, GRAY], [0.05, 0.55, 0, 0.36, RED], [0.62, -0.38, 0, 0.36, RED], [-0.2, -0.32, 0, 0.36, RED], [0.86, -0.02, 0.1, 0.2, WHITE], [-0.62, -0.42, 0.2, 0.36, VIOLET]],
  citric: [[0, 0, 0, 0.32, GRAY], [-0.62, 0, 0.15, 0.32, GRAY], [0.62, 0, 0.15, 0.32, GRAY], [0, -0.55, 0, 0.32, GRAY], [-0.8, 0.42, 0.2, 0.27, RED], [-0.74, -0.42, 0.2, 0.27, RED], [0.8, 0.42, 0.2, 0.27, RED], [0.74, -0.42, 0.2, 0.27, RED], [0.3, -0.8, 0.1, 0.27, RED], [-0.3, -0.8, 0.1, 0.27, RED], [0, 0.5, 0.1, 0.27, RED]],
};
const MOST_PIECES = Math.max(...Object.values(PARTICLES).map((p) => p.length));
const R = STEP * 0.46;

/** Where the `i`th particle goes: each box fills from the bottom up. */
function cellOf(i: number): [number, number, number] {
  const k = i % DOTS_PER_MOLE;
  const at = (n: number, of: number) => (n - (of - 1) / 2) * STEP;
  return [BOX_X[Math.floor(i / DOTS_PER_MOLE)] + at(k % N.x, N.x), at(Math.floor(k / (N.x * N.z)), N.y), at(N.z - 1 - (Math.floor(k / N.x) % N.z), N.z)];
}
const CELLS = Array.from({ length: DOTS_PER_MOLE * 2 }, (_, i) => cellOf(i));

/** What the displays over it say. */
export function readoutsOf(shows: CounterShows, reads: string): Readout[] {
  const s = typeof shows === "object" ? SUBSTANCES[shows.of] : null;
  const grams = typeof shows === "object" ? shows.grams : 0;
  const off = shows === "off";
  return [
    { title: "On the balance", value: `${reads} g`, w: 0.19 },
    { title: "Moles", value: off ? null : `${three(s ? molesOf(s, grams) : 0)} mol`, w: 0.19 },
    { title: `Number of ${off || !s ? "particles" : s.particles}`, value: off ? null : s ? sci(particlesOf(s, grams)) : "0", w: 0.25 },
  ];
}

const start = new THREE.Vector3();
export function ParticleCounter({ shows }: { shows: CounterShows }) {
  const turning = useRef<THREE.Group>(null);
  const still = useMemo(() => reducedMotion(), []);
  const off = shows === "off";
  const of = typeof shows === "object" ? shows.of : null;
  const moles = typeof shows === "object" ? molesOf(SUBSTANCES[shows.of], shows.grams) : 0;
  const made = useMade(() => {
    const box = new THREE.BoxGeometry(...SIZE);
    return { box, edges: new THREE.EdgesGeometry(box), glass: glassMaterial(HOLO.light, 0.02), line: new THREE.LineBasicMaterial({ color: HOLO.pale, transparent: true, opacity: 0.75, toneMapped: false }), full: new THREE.LineBasicMaterial({ color: HOLO.gold, toneMapped: false }) };
  });
  /** How much of each particle is there now: 0 in the boat, 1 in its place. */
  const there = useRef<number[]>(CELLS.map(() => 0));
  const last = useRef<SubstanceId | null>(of);
  useFrame((_, dt) => {
    const g = turning.current;
    if (!g) return;
    turnWithTable(g);
    g.updateMatrixWorld();
    if (of) last.current = of;
    const want = off ? 0 : moles * DOTS_PER_MOLE;
    const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 7);
    there.current = there.current.map((t, i) => {
      const to = Math.min(1, Math.max(0, want - i));
      return Math.abs(to - t) < 0.004 ? to : t + (to - t) * k;
    });
  });
  const draw = (pen: Pen) => {
    const g = turning.current;
    if (!g || off) return;
    // They rise from the boat to their places.
    g.worldToLocal(start.copy(PAN)).setY(start.y + 0.02);
    CELLS.forEach(([x, y, z], i) => {
      const t = there.current[i];
      const share = Math.min(1, Math.max(0, moles * DOTS_PER_MOLE - i));
      if (t < 0.04 || !last.current) return pen.ball(x, y, z, 0.0021, "#3d84a3");
      // Part of one is drawn smaller. One on its way comes up from the boat.
      const e = share > 0 ? Math.min(1, t / share) : 1;
      const size = R * Math.cbrt(share > 0 ? share : t) * (share > 0 ? 0.35 + 0.65 * e : 1);
      const [px, py, pz] = [start.x + (x - start.x) * e, start.y + (y - start.y) * e, start.z + (z - start.z) * e];
      for (const [dx, dy, dz, r, color] of PARTICLES[last.current]) pen.ball(px + dx * size, py + dy * size, pz + dz * size, r * size, color);
    });
  };
  const words = SIZE[1] / 2 + 0.024;
  return (
    <group position={[TANK_AT.x, TANK_AT.y + 0.012, TANK_AT.z - PROJECTOR.z]}>
      <group ref={turning}>
        <HoloParticles marks={[]} max={CELLS.length * MOST_PIECES} coarse draw={draw} />
        {BOX_X.map((x, i) => {
          const full = moles - i >= 0.9985;
          return (
            <group key={x} position={[x, 0, 0]}>
              <mesh geometry={made.box} material={made.glass} renderOrder={3} raycast={() => null} />
              <lineSegments geometry={made.edges} material={full ? made.full : made.line} renderOrder={3} raycast={() => null} />
              <HoloWords text={full ? "1 mol, full ✓" : "1 mol"} at={[0, words, 0]} size={0.034} color={full ? HOLO.gold : undefined} />
            </group>
          );
        })}
        {off && <HoloWords text="Counter off" at={[0, 0, SIZE[2] / 2 + 0.02]} size={0.05} />}
        {!off && <HoloWords text={moles > 2 ? "More than 2 mol: the rest doesn’t fit" : "each one stands for about 10²² particles"} at={[0, -words - 0.012, SIZE[2] / 2]} size={0.028} color="#a9d9ee" />}
      </group>
    </group>
  );
}
