"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { elementOf, ion, type ElementId } from "@/lib/labs/metals/chem";
import type { Stage } from "@/lib/labs/metals/stage";
import { CROSS, FACE, RADIUS, ZONE, crossing, settled, step, viewOf, type Particle, type Trade, type View } from "@/lib/labs/metals/window";
import { Sign, reducedMotion } from "../guided/parts";
import { IonShape } from "../ions/window";
import { atomColor, beakerLook, ionColor, metalColor } from "./places";

// The magnified surface in the viewer's window (lib/labs/metals/window.ts
// says where everything is), and a small picture of the beaker as you'd see it.

const doneOf = (v: View) => v.trades.filter((t) => t.done).length;
export function MagnifiedSurface({ stage }: { stage: Stage }) {
  const key = `${stage.solution} ${stage.element}`;
  const still = reducedMotion();
  const make = () => {
    const view = viewOf(stage, null);
    return still ? settled(view) : view;
  };
  const [now, setNow] = useState(() => ({ key, view: make(), done: 0 }));
  if (now.key !== key) setNow({ key, view: make(), done: 0 });
  const { view } = now;
  const total = view.trades.length;
  const strip = stage.element !== null && elementOf(stage.element).kind !== "halogen";
  return (
    <>
      <Run key={key} view={view} still={still} onTrade={(done) => setNow((n) => ({ ...n, done }))} />
      {strip && (
        <mesh position={[(ZONE.left - 0.008 + FACE) / 2, 0, -0.024]}>
          <boxGeometry args={[FACE - ZONE.left + 0.004, 0.308, 0.004]} />
          <meshStandardMaterial color={metalColor(stage.element!)} roughness={0.6} />
        </mesh>
      )}
      {view.particles.map((p) => (
        <Ball key={`${key} ${p.key}`} p={p} charged={p.charged} />
      ))}
      {view.trades.map((t, i) => (
        <Electrons key={`${key} ${i}`} view={view} trade={t} />
      ))}
      <BeakerPicture stage={stage} along={still ? 1 : total ? now.done / total : 0} />
    </>
  );
}

function Run({ view, still, onTrade }: { view: View; still: boolean; onTrade: (done: number) => void }) {
  const last = useRef(0);
  useFrame((_, dt) => {
    if (still) return;
    step(view, Math.min(dt, 0.05));
    const done = doneOf(view);
    if (done === last.current) return;
    last.current = done;
    onTrade(done);
  });
  return null;
}

function Ball({ p, charged }: { p: Particle; charged: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    ref.current?.position.set(p.x, p.y, 0);
  });
  const r = RADIUS;
  const group = p.id === "SO4" || p.id === "NO3";
  const text = charged ? ion(p.id) : elementOf(p.id as ElementId).symbol;
  return (
    <group ref={ref} position={[p.x, p.y, 0]}>
      {group ? (
        <IonShape id={p.id as "SO4" | "NO3"} r={r} />
      ) : (
        <mesh castShadow>
          <sphereGeometry args={[r * 0.96, 28, 20]} />
          <meshPhysicalMaterial color={charged ? ionColor(p.id) : atomColor(p.id as ElementId)} roughness={0.36} clearcoat={0.5} clearcoatRoughness={0.25} />
        </mesh>
      )}
      <Sign text={text} color={charged ? "#ffffff" : "#16202b"} halo={charged ? "#16202b" : "#ffffff"} size={r * (group ? 1.25 : 1.4)} lift={r * 1.5} />
    </group>
  );
}

/** The electrons of one trade, on their way across. */
function Electrons({ view, trade }: { view: View; trade: Trade }) {
  const ref = useRef<THREE.Group>(null);
  const total = trade.givers.length * trade.gives;
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const along = crossing(view, trade);
    g.visible = along !== null;
    if (along === null) return;
    const at = (key: number) => view.particles.find((p) => p.key === key)!;
    const ease = along * along * (3 - 2 * along);
    g.children.forEach((e, i) => {
      const from = at(trade.givers[Math.floor(i / trade.gives)]);
      const to = at(trade.takers[Math.floor((i * trade.takers.length) / total)]);
      const side = i % 2 ? -1 : 1;
      e.position.set(from.x + (to.x - from.x) * ease, from.y + (to.y - from.y) * ease + side * (0.006 + Math.sin(ease * Math.PI) * 0.012), RADIUS * 1.7);
    });
  });
  return (
    <group ref={ref} visible={false} userData={{ seconds: CROSS }}>
      {Array.from({ length: total }, (_, i) => (
        <group key={i}>
          <ElectronBall />
        </group>
      ))}
    </group>
  );
}
const ElectronBall = () => (
  <>
    <mesh>
      <sphereGeometry args={[0.0095, 20, 14]} />
      <meshBasicMaterial color="#ffd54a" toneMapped={false} />
    </mesh>
    <Sign text="e⁻" color="#16202b" size={0.0185} lift={0.012} />
  </>
);

// ---------------------------------------------------------------- what you'd see

const BUBBLES = [[-0.018, -0.02, 0.0022], [-0.013, 0.004, 0.003], [0.015, -0.014, 0.0026], [0.018, 0.009, 0.0021], [-0.02, 0.016, 0.0026], [0.012, 0.02, 0.003], [0.021, -0.028, 0.002]];
const Flat = ({ w, h, x = 0, y = 0, z, color, opacity }: { w: number; h: number; x?: number; y?: number; z: number; color: string; opacity?: number }) => (
  <mesh position={[x, y, z]}>
    <planeGeometry args={[w, h]} />
    <meshBasicMaterial color={color} toneMapped={false} transparent={opacity !== undefined} opacity={opacity ?? 1} />
  </mesh>
);
/** The beaker from the side, at the top right of the window, and what the yellow balls are. */
function BeakerPicture({ stage, along }: { stage: Stage; along: number }) {
  const { liquid, strip, coat, bubbles } = beakerLook(stage, along);
  return (
    <>
      <group position={[0.217, 0.083, 0]}>
        <Flat w={0.084} h={0.108} z={0} color="#ffffff" />
        <Flat w={0.06} h={0.086} y={-0.004} z={0.0006} color="#8d99a5" />
        <Flat w={0.056} h={0.086} y={-0.002} z={0.001} color="#f3f6f8" />
        <Flat w={0.056} h={0.062} y={-0.014} z={0.0014} color={liquid} />
        {strip && <Flat w={0.015} h={0.086} y={0.004} z={0.0018} color={strip} />}
        {coat && <Flat w={0.018} h={0.047} y={-0.0155} z={0.0022} color={coat} opacity={0.35 + 0.65 * along} />}
        {bubbles &&
          BUBBLES.map(([x, y, r], i) => (
            <mesh key={i} position={[x, y - 0.006, 0.0026]}>
              <ringGeometry args={[r * 0.6, r, 16]} />
              <meshBasicMaterial color="#4e6a80" toneMapped={false} />
            </mesh>
          ))}
        <Sign text="the beaker" color="#ffffff" halo="#2c3f55" size={0.027} lift={0.004} offset={[0, -0.068]} />
      </group>
      <group position={[0.19, -0.115, 0]}>
        <ElectronBall />
        <Sign text="electron" color="#ffffff" halo="#2c3f55" size={0.024} lift={0.004} offset={[0.036, 0]} />
      </group>
    </>
  );
}
