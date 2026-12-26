"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MOST, pieceText, piecesOf, pretty, speciesOf, type PieceId } from "@/lib/labs/balancing/chem";
import { CAPTION_Y, ROOM, bend, layoutOf, shapeOf, sizeOf } from "@/lib/labs/balancing/plan";
import type { Stage } from "@/lib/labs/balancing/stage";
import { reducedMotion } from "../guided/parts";
import { TANK_AT } from "../guided/things";
import { HoloArrows, type Arrow } from "../shell/hologram/arrows";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/layout";
import { HoloParticles, type Mark, type Pen } from "../shell/hologram/particles";
import { HologramTank } from "../shell/hologram/tank";
import { turnWithTable } from "../shell/hologram/turntable";
import { HoloWords } from "../shell/hologram/words";
import { colorOf } from "./places";

// The plan in the hologram table's light: solid atoms on the left, outlines
// on the right, written like the equation. lib/labs/balancing/plan.ts says
// where everything is; here the atoms move there. It turns with the table.

const letters = (p: PieceId): Mark => ({ text: pieceText(p), color: "#ffffff", halo: "#0b1420" });
const faint = (p: PieceId): Mark => ({ text: pieceText(p), color: "#a9d9ee" });
const EMPTY: Mark = { ring: "#9fdcf5" };
const ALARM: Mark = { ring: "#ffc02e" };
/** A ring that's this much of the ball's radius is this high. */
const RINGED = 2.3;
/** How far a ball's letters are in front of it, and how high they are, for its radius. */
const LIFT = 1.05;
const LETTERS = 1.35;

/** One particle's model, for its pad and for the student's hand. */
export function Particle({ formula, r }: { formula: string; r: number }) {
  const { spots } = shapeOf(formula);
  const kinds = useMemo(() => [...new Set(piecesOf(formula))], [formula]);
  const marks = useMemo(() => kinds.map(letters), [kinds]);
  return <HoloParticles marks={marks} max={spots.length} draw={(pen) => atoms(pen, formula, kinds, r)} />;
}
function atoms(pen: Pen, formula: string, kinds: readonly PieceId[], r: number, x = 0, y = 0, z = 0) {
  for (const s of shapeOf(formula).spots) {
    const size = sizeOf(s.piece) * r;
    pen.ball(x + s.x * r, y + s.y * r, z + s.z * r, size * 0.97, colorOf(s.piece));
    pen.mark(kinds.indexOf(s.piece), x + s.x * r, y + s.y * r, z + s.z * r, size * LETTERS, size * LIFT);
  }
}

const FLIGHT = 1.1;
const STAGGER = 0.9;
/** The light the plan is in: wider than a tank of solution, for both sides of an equation. */
export const PLAN_REACH = 0.33;
const ARROW: Arrow[] = [{ tip: [0.034, CAPTION_Y, 0], way: [1, 0, 0], long: 0.068 }];
const v = new THREE.Vector3();
const which = (key: string) => key.split("-").map(Number);

/** The whole plan. The equation it's for never changes while it's mounted: a new one gets a new key. `pads`: where each particle comes from. */
export function Plan({ stage, pads }: { stage: Stage; pads: readonly THREE.Vector3[] }) {
  const { eq, n, ran } = stage;
  const layout = useMemo(() => layoutOf(eq, n), [eq, n]);
  const list = speciesOf(eq);
  /** Long formulas are written smaller, so they stay apart. */
  const words = list.some((s) => s.formula.length > 6) ? 0.031 : 0.039;
  const still = useMemo(() => reducedMotion(), []);
  const { kinds, marks, max } = useMemo(() => {
    const of = speciesOf(eq).map((s) => piecesOf(s.formula));
    const found = [...new Set(of.flat())];
    return { kinds: found, marks: [...found.map(letters), ...found.map(faint), EMPTY, ALARM], max: MOST * of.reduce((sum, p) => sum + p.length, 0) };
  }, [eq]);
  const turning = useRef<THREE.Group>(null);
  /** Where each atom is now. */
  const now = useRef(new Map<string, THREE.Vector3>());
  const first = useRef(true);
  const clock = useRef(0);
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);

  // Which particle is under the pointer, for taking one out of the plan.
  useEffect(() => {
    hands.nearest = (x, y, reach) => {
      const g = turning.current;
      if (!g) return null;
      const box = dom.getBoundingClientRect();
      let best: { key: string; score: number; at: THREE.Vector3 } | null = null;
      for (const b of [...layout.balls.filter((b) => !ran || b.to === null), ...layout.outlines]) {
        const at = v.set(b.x, b.y, b.z).applyMatrix4(g.matrixWorld).clone();
        const far = at.distanceTo(camera.position);
        v.copy(at).project(camera);
        const d = Math.hypot(box.left + ((v.x + 1) / 2) * box.width - x, box.top + ((1 - v.y) / 2) * box.height - y);
        const score = far * 1000 + d;
        if (d <= reach && (!best || score < best.score)) best = { key: b.key, score, at };
      }
      if (!best) return null;
      const [i, k] = which(best.key);
      return { what: `s${i}`, index: k, at: best.at };
    };
    return () => {
      hands.nearest = null;
    };
  }, [camera, dom, layout, ran]);

  useFrame(({ clock: time }, dt) => {
    const g = turning.current;
    if (!g) return;
    turnWithTable(g, still ? 0 : Math.sin(time.elapsedTime * 0.4) * 0.12);
    g.updateMatrixWorld();
    const d = Math.min(dt, 0.05);
    clock.current = ran ? clock.current + d : 0;
    const at = now.current;
    const k = still ? 1 : 1 - Math.exp(-d * 8);
    layout.balls.forEach((b, i) => {
      let p = at.get(b.key);
      if (!p) {
        // A new one comes from the student's hand, or from its pad.
        const [s] = which(b.key);
        const from = first.current || still ? null : hands.dropped?.what === `s${s}` ? hands.dropped.at : pads[s];
        p = from ? g.worldToLocal(from.clone()) : new THREE.Vector3(b.x, b.y, b.z);
        at.set(b.key, p);
      }
      const to = ran && b.to !== null ? layout.outlines[b.to] : null;
      if (!to) return void p.lerp(v.set(b.x, b.y, b.z), k);
      const t = still ? 1 : THREE.MathUtils.clamp((clock.current - (i / layout.balls.length) * STAGGER) / FLIGHT, 0, 1);
      const e = t * t * (3 - 2 * t);
      // Over the middle, a little toward the student.
      p.set(b.x + (to.x - b.x) * e, b.y + (to.y - b.y) * e + Math.sin(e * Math.PI) * 0.03, b.z + (to.z - b.z) * e + Math.sin(e * Math.PI) * 0.09);
    });
    for (const key of at.keys()) if (!layout.balls.some((b) => b.key === key)) at.delete(key);
    first.current = false;
    hands.dropped = hands.pulled = null;
  });

  const draw = (pen: Pen) => {
    const { r } = layout;
    const held = hands.held?.moved && hands.held.index !== null ? hands.held : null;
    const taken = held ? `${held.what.slice(1)}-${held.index}-` : null;
    for (const o of layout.outlines) {
      if (taken && o.key.startsWith(taken)) continue;
      const size = sizeOf(o.piece) * r;
      const missing = ran && !o.filled;
      pen.mark(kinds.length * 2 + (missing ? 1 : 0), o.x, o.y, o.z, size * RINGED, 0);
      if (!ran || missing) pen.mark(kinds.length + kinds.indexOf(o.piece), o.x, o.y, o.z, size * LETTERS * 0.9, 0);
    }
    for (const b of layout.balls) {
      const p = now.current.get(b.key);
      if (!p || (taken && b.key.startsWith(taken))) continue;
      const size = sizeOf(b.piece) * r;
      pen.ball(p.x, p.y, p.z, size * 0.97, colorOf(b.piece));
      pen.mark(kinds.indexOf(b.piece), p.x, p.y, p.z, size * LETTERS, size * LIFT);
      // Nowhere to go: said once the others have gone.
      if (ran && b.to === null && (still || clock.current > STAGGER + FLIGHT * 0.6)) pen.mark(kinds.length * 2 + 1, p.x, p.y, p.z, size * RINGED * (still ? 1.35 : 1.35 + Math.sin(clock.current * 5) * 0.08), size * 0.5);
    }
    if (held && turning.current) {
      const p = turning.current.worldToLocal(v.copy(held.at));
      atoms(pen, list[Number(held.what.slice(1))].formula, kinds, r, p.x, p.y, p.z);
    }
  };
  return (
    <group position={[TANK_AT.x, TANK_AT.y, TANK_AT.z - PROJECTOR.z]}>
      <HologramTank r={PLAN_REACH} tall={0.36} />
      <group ref={turning}>
        <HoloParticles marks={marks} max={max} draw={draw} />
        {list.map((s, i) => (
          <HoloWords key={i} text={`${n[i] === 1 ? "" : `${n[i]} `}${pretty(s.formula)}`} at={[layout.columns[i], CAPTION_Y, bend(layout.columns[i])]} size={words} />
        ))}
        {layout.pluses.map((x, i) => (
          <HoloWords key={i} text="+" at={[x, CAPTION_Y, bend(x)]} size={words} />
        ))}
        <HoloArrows arrows={ARROW} color="#e6f8ff" />
        <HoloWords text="reactants" at={[-0.165, CAPTION_Y + 0.036, bend(0.165)]} size={0.026} color="#8fd6ee" />
        <HoloWords text="products" at={[0.165, CAPTION_Y + 0.036, bend(0.165)]} size={0.026} color="#8fd6ee" />
        <mesh position={[0, (ROOM.top + ROOM.bottom) / 2, 0]} raycast={() => null}>
          <cylinderGeometry args={[0.0011, 0.0011, ROOM.top - ROOM.bottom, 8]} />
          <meshBasicMaterial color="#5fb6d6" transparent opacity={0.6} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
