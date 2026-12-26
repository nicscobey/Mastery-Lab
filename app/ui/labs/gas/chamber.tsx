"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { HOT_WATER, type Stage } from "@/lib/labs/gas/gas";
import { BOTTLE, CAN, CYLINDER, FLASH, RADIUS, balloonAt, canRadius, pistonAt, settled, speedAt, step, viewOf, type View } from "@/lib/labs/gas/particles";
import { reducedMotion } from "../guided/parts";
import { TANK_AT, TANK_SIZE, glows } from "../guided/things";
import { HoloArrows, type Arrow } from "../shell/hologram/arrows";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { useMade } from "../shell/hologram/light";
import { HoloParticles, type Mark, type Pen } from "../shell/hologram/particles";
import { HologramTank, glassMaterial } from "../shell/hologram/tank";
import { turnWithTable } from "../shell/hologram/turntable";
import { HoloWords } from "../shell/hologram/words";

// The gas in the hologram table's light, and what holds it: a cylinder with
// a piston, a bottle with a balloon on it, or a soda can (lib/labs/gas/
// particles.ts says where everything is). It turns with the table.

const COLD = new THREE.Color("#5aa9ff");
const WARM = new THREE.Color("#ffd98a");
const HOT = new THREE.Color("#ff7a3d");
const DROP = "#2f7fd6";
const mixed = new THREE.Color();
/** Blue when it's cold, through yellow, to orange when it's hot, in steps of 10 K. */
function heatColor(heat: number) {
  const T = Math.round(heat / 10) * 10;
  return `#${(T < 300 ? mixed.copy(COLD).lerp(WARM, Math.max(0, (T - 150) / 150)) : mixed.copy(WARM).lerp(HOT, Math.min(1, (T - 300) / 300))).getHexString()}`;
}

const FLASHES: Mark[] = [{ ring: "#ffe14d" }];
/** The container's floor, from the table's top. */
const FLOOR = TANK_AT.y - TANK_SIZE.tall / 2;

export function MagnifiedGas({ stage, hide }: { stage: Stage; /** How much gas there is, is the question. */ hide: boolean }) {
  const still = reducedMotion();
  const key = JSON.stringify(stage);
  const make = (before: { scene: string; view: View } | null) => {
    const view = viewOf(stage, before && before.scene === stage.scene ? before.view : null);
    return still ? settled(view, stage) : view;
  };
  // The same gas goes on when only its settings change; another container starts fresh.
  const [now, setNow] = useState(() => ({ key, scene: stage.scene, view: make(null) }));
  if (now.key !== key) setNow({ key, scene: stage.scene, view: make(now) });
  const { view } = now;
  const turning = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (turning.current) turnWithTable(turning.current);
    hands.dropped = null;
    // A slow computer takes several small steps, so nothing flies through a wall.
    if (!still) for (let left = Math.min(dt, 0.12); left > 0; left -= 0.02) step(view, stage, Math.min(left, 0.02));
  });
  const draw = (pen: Pen) => {
    const color = heatColor(view.heat);
    // The longer its streak, the faster it's going.
    const long = speedAt(view.heat) * 0.36;
    for (const p of view.particles) {
      pen.ball(p.x, p.y, p.z, RADIUS, p.gas ? color : DROP);
      const back = -Math.min(long, p.ran);
      if (p.gas) pen.streak(p.x, p.y, p.z, p.vx * back, p.vy * back, p.vz * back, RADIUS * 0.8, color);
    }
    for (const f of view.flashes.slice(-60)) pen.mark(0, f.x, f.y, f.z, 0.026 + ((view.t - f.at) / FLASH) * 0.022, 0.004);
  };
  return (
    <group position={[0, FLOOR, TANK_AT.z - PROJECTOR.z]}>
      <group ref={turning}>
        <HoloParticles marks={FLASHES} max={64} streaks draw={draw} />
        {stage.scene === "can" && <SodaCan view={view} crushed={stage.crushed} />}
      </group>
      {stage.scene === "can" && <HoloWords text="air: 1 atm" at={[-0.25, 0.33, 0]} />}
      {stage.scene === "can" && <HoloWords text={stage.crushed ? "ice water" : "water vapor"} at={stage.crushed ? [0.28, 0.04, 0.03] : [0, 0.345, 0]} />}
      {stage.scene === "cylinder" && <Cylinder view={view} stage={stage} hide={hide} />}
      {stage.scene === "bottle" && <BalloonBottle view={view} T={stage.T} />}
    </group>
  );
}

const STEEL = { ...glows("#a9bccb"), emissiveIntensity: 0.3, metalness: 0.4, roughness: 0.35 };
/** Air pushing on the piston: over it, off the middle, where the rod is. */
const ON_PISTON: Arrow[] = [0.4, 2.5, 4.6].map((a) => ({ tip: [Math.cos(a) * 0.12, 0.012, Math.sin(a) * 0.12], way: [0, -1, 0], long: 0.062 }));

function Cylinder({ view, stage, hide }: { view: View; stage: Extract<Stage, { scene: "cylinder" }>; hide: boolean }) {
  const piston = useRef<THREE.Group>(null);
  useFrame(() => void piston.current?.position.setY(pistonAt(view.size)));
  const isLocked = stage.piston === "locked";
  const { r, tallest } = CYLINDER;
  return (
    <>
      <group position={[0, (tallest + 0.03) / 2, 0]}>
        <HologramTank r={r} tall={tallest + 0.03} />
      </group>
      <group ref={piston} position={[0, pistonAt(view.size), 0]}>
        {/* See-through, so the gas under it can be seen from above. */}
        <mesh position={[0, 0.005, 0]} renderOrder={2} raycast={() => null}>
          <cylinderGeometry args={[r - 0.002, r - 0.002, 0.01, 64]} />
          <meshBasicMaterial color="#6d8ba3" transparent opacity={0.42} depthWrite={false} toneMapped={false} />
        </mesh>
        {[0, 0.01].map((y) => (
          <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
            <torusGeometry args={[r - 0.003, 0.0022, 8, 72]} />
            <meshBasicMaterial color="#d3e6f2" toneMapped={false} />
          </mesh>
        ))}
        <mesh position={[0, 0.03, 0]} raycast={() => null}>
          <cylinderGeometry args={[0.007, 0.007, 0.042, 20]} />
          <meshStandardMaterial {...STEEL} />
        </mesh>
        <mesh position={[0, 0.052, 0]} raycast={() => null}>
          <cylinderGeometry args={[0.026, 0.026, 0.007, 32]} />
          <meshStandardMaterial {...STEEL} />
        </mesh>
        {isLocked ? (
          <mesh position={[r - 0.006, 0.006, 0]} rotation={[0, 0, Math.PI / 2]} raycast={() => null}>
            <capsuleGeometry args={[0.008, 0.05, 8, 18]} />
            <meshStandardMaterial {...glows("#f0443a")} roughness={0.4} />
          </mesh>
        ) : (
          <HoloArrows arrows={ON_PISTON} color="#ffffff" />
        )}
        <HoloWords text={isLocked ? "piston locked" : "air: 1 atm"} at={[isLocked ? r + 0.145 : r + 0.1, isLocked ? 0.008 : 0.05, 0.02]} />
      </group>
      <HoloWords text={hide ? "? moles of gas" : `${stage.n} mol of gas`} at={[-r - 0.105, 0.03, 0.06]} />
    </>
  );
}

/** A band of water round the bottom of something. */
function Bath({ r, tall, color }: { r: number; tall: number; color: string }) {
  const made = useMade(() => ({ side: new THREE.CylinderGeometry(r, r, tall, 64, 1, true), top: new THREE.CircleGeometry(r, 64) }));
  return (
    <>
      {[made.side, made.top].map((shape, i) => (
        <mesh key={i} geometry={shape} position={[0, i ? tall : tall / 2, 0]} rotation={[i ? -Math.PI / 2 : 0, 0, 0]} renderOrder={2} raycast={() => null}>
          <meshBasicMaterial color={color} transparent opacity={i ? 0.42 : 0.32} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

const b = BOTTLE;
const bottleSide = [[0, 0], [b.r, 0], [b.r, 0.004], [b.r, b.shoulder - 0.012], [b.r - 0.01, b.shoulder], [b.neck + 0.008, b.shoulder + 0.006], [b.neck, b.shoulder + 0.016], [b.neck, b.mouth]].map(([x, y]) => new THREE.Vector2(x, y));
function BalloonBottle({ view, T }: { view: View; T: number }) {
  const balloon = useRef<THREE.Mesh>(null);
  const made = useMade(() => ({ bottle: new THREE.LatheGeometry(bottleSide, 72), ball: new THREE.SphereGeometry(1, 48, 32), rubber: glassMaterial("#ff6f9f", 0.5) }));
  useFrame(() => {
    balloon.current?.position.setY(balloonAt(view.size));
    balloon.current?.scale.setScalar(view.size);
  });
  const hot = T === HOT_WATER;
  const bath = hot ? "#ff8a52" : T < 300 ? "#4fa3f0" : null;
  return (
    <>
      <HologramTank r={b.r} tall={b.shoulder} shape={made.bottle} fill={0.02} />
      <mesh ref={balloon} geometry={made.ball} material={made.rubber} position={[0, balloonAt(view.size), 0]} scale={view.size} renderOrder={3} raycast={() => null} />
      {bath && <Bath key={bath} r={0.18} tall={0.09} color={bath} />}
      {bath && <HoloWords text={hot ? "hot water" : "ice water"} at={[0.27, 0.045, 0.05]} />}
      <HoloWords text="balloon" at={[-0.18, 0.3, 0]} />
      <HoloWords text="air: 1 atm" at={[0.2, 0.3, 0]} />
    </>
  );
}

const ROUND = 60;
const ROWS = 26;
/** Pushes all round it, at three heights: in from the air, and out from the gas. */
const pushes = (tip: number, inward: boolean, long: number): Arrow[] =>
  [0.06, 0.155, 0.25].flatMap((y, k) =>
    [0, 1, 2, 3].map((i) => {
      const a = (i / 4) * Math.PI * 2 + k * 0.5;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      return { tip: [x * tip, y, z * tip], way: inward ? [-x, 0, -z] : [x, 0, z], long };
    }),
  );
const AIR_IN = pushes(CAN.r + 0.012, true, 0.062);
const GAS_OUT = pushes(CAN.r - 0.008, false, 0.045);
function SodaCan({ view, crushed }: { view: View; crushed: boolean }) {
  const drawn = useRef(-1);
  const made = useMade(() => ({ wall: new THREE.CylinderGeometry(1, 1, 1, ROUND, ROWS, true) }));
  const bend = useMemo(
    () => (wall: THREE.BufferGeometry, size: number) => {
      const at = wall.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i += 1) {
        const y = CAN.tall * (1 - Math.floor(i / (ROUND + 1)) / ROWS);
        const a = ((i % (ROUND + 1)) / ROUND) * Math.PI * 2;
        const r = canRadius(y, size, a);
        at.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
      }
      at.needsUpdate = true;
      wall.computeVertexNormals();
    },
    [],
  );
  useFrame(() => {
    if (Math.abs(drawn.current - view.size) < 0.002) return;
    drawn.current = view.size;
    bend(made.wall, view.size);
  });
  useEffect(() => () => void (drawn.current = -1), []);
  return (
    <>
      <HologramTank r={CAN.r} tall={CAN.tall} shape={made.wall} fill={0.07} />
      {crushed && <Bath r={0.19} tall={0.085} color="#4fa3f0" />}
      <HoloArrows arrows={AIR_IN} color="#ffffff" />
      {!crushed && <HoloArrows arrows={GAS_OUT} color="#ffc24a" />}
    </>
  );
}
