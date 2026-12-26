"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { HOT_WATER, type Stage } from "@/lib/labs/gas/gas";
import { BOTTLE, CAN, FLASH, RADIUS, TUBE, canHalf, settled, speedAt, step, viewOf, type View } from "@/lib/labs/gas/window";
import { reducedMotion } from "../guided/parts";

// What's in the viewer's window: the gas's particles, and what holds them
// (lib/labs/gas/window.ts says where everything is).

const COLD = new THREE.Color("#5aa9ff");
const WARM = new THREE.Color("#ffd98a");
const HOT = new THREE.Color("#ff7a3d");
/** Blue when it's cold, through yellow, to orange when it's hot. */
function heatColor(T: number, out: THREE.Color) {
  return T < 300 ? out.copy(COLD).lerp(WARM, Math.max(0, (T - 150) / 150)) : out.copy(WARM).lerp(HOT, Math.min(1, (T - 300) / 300));
}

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
  useFrame((_, dt) => {
    // A slow computer takes several small steps, so nothing flies through a wall.
    if (!still) for (let left = Math.min(dt, 0.12); left > 0; left -= 0.02) step(view, stage, Math.min(left, 0.02));
  });
  return (
    <>
      {stage.scene === "cylinder" ? <Tube view={view} stage={stage} hide={hide} /> : stage.scene === "bottle" ? <BalloonBottle view={view} T={stage.T} /> : <SodaCan view={view} crushed={stage.crushed} />}
      <Particles view={view} water={stage.scene === "can"} />
    </>
  );
}

const MOST = 60;
const FLASHES = 40;
function Particles({ view, water }: { view: View; water: boolean }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const streaks = useRef<THREE.InstancedMesh>(null);
  const flashes = useRef<THREE.InstancedMesh>(null);
  const tools = useMemo(() => ({ o: new THREE.Object3D(), c: new THREE.Color(), drop: new THREE.Color("#2f7fd6") }), []);
  useFrame(() => {
    const [b, k, f] = [balls.current, streaks.current, flashes.current];
    if (!b || !k || !f) return;
    const { o, c, drop } = tools;
    const speed = speedAt(view.heat);
    heatColor(view.heat, c);
    for (let i = 0; i < MOST; i += 1) {
      const p = view.particles[i];
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(p ? 1 : 0);
      o.position.set(p?.x ?? 0, p?.y ?? 0, 0);
      o.updateMatrix();
      b.setMatrixAt(i, o.matrix);
      b.setColorAt(i, p && !p.gas ? drop : c);
      const long = p?.gas ? speed * 0.19 : 0;
      o.position.set((p?.x ?? 0) - ((p?.vx ?? 0) * long) / 2, (p?.y ?? 0) - ((p?.vy ?? 0) * long) / 2, -0.003);
      o.rotation.set(0, 0, p ? Math.atan2(p.vy, p.vx) : 0);
      o.scale.set(long, long ? 0.0042 : 0, 1);
      o.updateMatrix();
      k.setMatrixAt(i, o.matrix);
    }
    for (let i = 0; i < FLASHES; i += 1) {
      const hit = view.flashes[view.flashes.length - 1 - i];
      const age = hit ? (view.t - hit.at) / FLASH : 1;
      o.rotation.set(0, 0, 0);
      o.position.set(hit?.x ?? 0, hit?.y ?? 0, 0.004);
      o.scale.setScalar(age < 1 ? 0.5 + age * 0.8 : 0);
      o.updateMatrix();
      f.setMatrixAt(i, o.matrix);
    }
    for (const m of [b, k, f]) m.instanceMatrix.needsUpdate = true;
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
  });
  return (
    <group userData={{ water }}>
      <instancedMesh ref={balls} args={[undefined, undefined, MOST]} frustumCulled={false} raycast={() => {}}>
        <sphereGeometry args={[RADIUS, 18, 12]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={streaks} args={[undefined, undefined, MOST]} frustumCulled={false} raycast={() => {}}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.6} toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={flashes} args={[undefined, undefined, FLASHES]} frustumCulled={false} raycast={() => {}}>
        <ringGeometry args={[0.0055, 0.0105, 20]} />
        <meshBasicMaterial color="#ffe14d" transparent opacity={0.95} toneMapped={false} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

const Wall = ({ x, y, w, h, color = "#dfe7ee" }: { x: number; y: number; w: number; h: number; color?: string }) => (
  <mesh position={[x, y, 0]} castShadow>
    <boxGeometry args={[w, h, 0.034]} />
    <meshStandardMaterial color={color} roughness={0.35} metalness={0.25} />
  </mesh>
);
/** White words, as wide as they need (a `Sign` squeezes anything longer than a few letters). */
function Say({ text, x, y, size = 0.03 }: { text: string; x: number; y: number; size?: number }) {
  const { map, wide } = useMemo(() => wordsTexture(text), [text]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh position={[x, y, 0.006]} raycast={() => {}} renderOrder={4}>
      <planeGeometry args={[size * wide, size]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
function wordsTexture(text: string) {
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d")!;
  const font = "600 84px system-ui, sans-serif";
  c.font = font;
  canvas.width = Math.ceil(c.measureText(text).width) + 28;
  canvas.height = 112;
  c.font = font;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.lineWidth = 12;
  c.strokeStyle = "#22344a";
  c.fillStyle = "#ffffff";
  c.strokeText(text, canvas.width / 2, 60);
  c.fillText(text, canvas.width / 2, 60);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, wide: canvas.width / canvas.height };
}
/** An arrow that pushes: from its tail to its tip, along x (or y). */
function Push({ x, y, long, turn = 0, color = "#ffffff" }: { x: number; y: number; long: number; turn?: number; color?: string }) {
  return (
    <group position={[x, y, 0.004]} rotation={[0, 0, turn]}>
      <mesh position={[long / 2 - 0.004, 0, 0]}>
        <planeGeometry args={[long - 0.008, 0.006]} />
        <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[long - 0.007, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <circleGeometry args={[0.0115, 3, Math.PI / 2]} />
        <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

const THICK = 0.01;
function Tube({ view, stage, hide }: { view: View; stage: Extract<Stage, { scene: "cylinder" }>; hide: boolean }) {
  const piston = useRef<THREE.Group>(null);
  const gas = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const long = view.size * TUBE.longest;
    if (piston.current) piston.current.position.x = TUBE.left + long;
    // Dark where the gas is; past the piston it's the room's air.
    gas.current?.scale.setX(long);
    gas.current?.position.setX(TUBE.left + long / 2);
  });
  const { left, bottom, top, longest } = TUBE;
  const middle = (top + bottom) / 2;
  const wide = longest + 0.03;
  const isLocked = stage.piston === "locked";
  return (
    <>
      <mesh ref={gas} position={[left + (view.size * longest) / 2, middle, -0.02]} scale={[view.size * longest, 1, 1]}>
        <planeGeometry args={[1, top - bottom]} />
        <meshBasicMaterial color="#34506f" />
      </mesh>
      <Wall x={left - THICK / 2} y={middle} w={THICK} h={top - bottom + THICK * 2} />
      <Wall x={left + wide / 2} y={top + THICK / 2} w={wide} h={THICK} />
      <Wall x={left + wide / 2} y={bottom - THICK / 2} w={wide} h={THICK} />
      <group ref={piston} position={[left + view.size * longest, 0, 0]}>
        <Wall x={0.008} y={middle} w={0.016} h={top - bottom - 0.002} color="#8593a3" />
        <mesh position={[0.05, middle, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.006, 0.006, 0.07, 16]} />
          <meshStandardMaterial color="#aab5c0" metalness={0.6} roughness={0.35} />
        </mesh>
        {isLocked ? (
          <mesh position={[0.008, top + 0.016, 0.004]} castShadow>
            <capsuleGeometry args={[0.006, 0.03, 6, 14]} />
            <meshStandardMaterial color="#d32f2f" roughness={0.4} />
          </mesh>
        ) : (
          [0.045, -0.045].map((y) => (
            <group key={y} position={[0.07, middle + y, 0]} rotation={[0, 0, Math.PI]}>
              <Push x={0} y={0} long={0.046} />
            </group>
          ))
        )}
      </group>
      <Say text={hide ? "? moles of gas" : `${stage.n} mol of gas`} x={left + 0.065} y={0.112} />
      <Say text={isLocked ? "piston locked" : "piston free"} x={0.03} y={0.112} />
      {!isLocked && <Say text="air: 1 atm" x={0.2} y={0.112} />}
    </>
  );
}

const outline = (points: [number, number][]) => new THREE.BufferGeometry().setFromPoints(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
const shapeOf = (points: [number, number][]) => new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));

function BalloonBottle({ view, T }: { view: View; T: number }) {
  const balloon = useRef<THREE.Group>(null);
  useFrame(() => {
    const b = balloon.current;
    if (!b) return;
    b.position.y = BOTTLE.mouth + view.size * 0.92;
    b.scale.setScalar(view.size);
  });
  const b = BOTTLE;
  const back = useMemo(() => shapeOf([[-b.half, b.bottom], [b.half, b.bottom], [b.half, b.shoulder], [b.neck, b.shoulder + 0.004], [b.neck, b.mouth], [-b.neck, b.mouth], [-b.neck, b.shoulder + 0.004], [-b.half, b.shoulder]]), [b]);
  useEffect(() => () => back.dispose(), [back]);
  const hot = T === HOT_WATER;
  const bath = hot ? "#c9683d" : T < 300 ? "#3f86c9" : null;
  const long = b.shoulder - b.bottom;
  return (
    <>
      {bath && (
        <mesh position={[0, -0.092, -0.024]}>
          <planeGeometry args={[0.25, 0.1]} />
          <meshBasicMaterial color={bath} />
        </mesh>
      )}
      {bath && <Say text={hot ? "hot water" : "ice water"} x={0.17} y={-0.09} size={0.034} />}
      <mesh geometry={back} position={[0, 0, -0.018]}>
        <meshBasicMaterial color="#34506f" />
      </mesh>
      {[-1, 1].map((k) => (
        <group key={k}>
          <Wall x={k * (b.half + 0.002)} y={(b.shoulder + b.bottom) / 2} w={0.004} h={long} />
          <Wall x={(k * (b.half + b.neck)) / 2} y={b.shoulder + 0.001} w={b.half - b.neck + 0.004} h={0.004} />
          <Wall x={k * (b.neck + 0.002)} y={(b.shoulder + b.mouth) / 2} w={0.004} h={b.mouth - b.shoulder} />
        </group>
      ))}
      <Wall x={0} y={b.bottom - 0.002} w={b.half * 2 + 0.008} h={0.004} />
      <group ref={balloon} position={[0, b.mouth + view.size * 0.92, -0.012]} scale={view.size}>
        <mesh>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial color="#b0436b" />
        </mesh>
        <mesh position={[0, 0, 0.001]}>
          <ringGeometry args={[0.95, 1.05, 48]} />
          <meshBasicMaterial color="#ff8fb5" toneMapped={false} />
        </mesh>
      </group>
      <Say text="balloon" x={-0.15} y={0.09} size={0.034} />
      <Say text="air: 1 atm" x={0.17} y={0.09} size={0.034} />
    </>
  );
}

const ROWS = 24;
function SodaCan({ view, crushed }: { view: View; crushed: boolean }) {
  const back = useRef<THREE.Mesh>(null);
  const sides = useRef<(THREE.Mesh | null)[]>([]);
  const make = (size: number): [number, number][] => {
    const at = (i: number) => CAN.bottom + ((CAN.top - CAN.bottom) * i) / ROWS;
    const right = Array.from({ length: ROWS + 1 }, (_, i): [number, number] => [canHalf(at(i), size), at(i)]);
    return [...right, ...right.map(([x, y]): [number, number] => [-x, y]).reverse()];
  };
  const drawn = useRef(-1);
  useFrame(() => {
    if (!back.current || Math.abs(drawn.current - view.size) < 0.002) return;
    drawn.current = view.size;
    const points = make(view.size);
    back.current.geometry.dispose();
    back.current.geometry = shapeOf(points);
    // The metal: short bars along the edge.
    points.forEach(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      const bar = sides.current[i];
      if (!bar) return;
      bar.position.set((x + nx) / 2, (y + ny) / 2, 0.002);
      bar.rotation.z = Math.atan2(ny - y, nx - x);
      bar.scale.x = Math.hypot(nx - x, ny - y) + 0.003;
    });
  });
  const first = useMemo(() => outline([[0, 0]]), []);
  useEffect(() => () => first.dispose(), [first]);
  const arrows = [0.045, -0.015, -0.075];
  return (
    <>
      {crushed && (
        <mesh position={[0, -0.11, -0.024]}>
          <planeGeometry args={[0.26, 0.07]} />
          <meshBasicMaterial color="#3f86c9" />
        </mesh>
      )}
      <mesh ref={back} geometry={first} position={[0, 0, -0.018]}>
        <meshBasicMaterial color="#34506f" side={THREE.DoubleSide} />
      </mesh>
      {Array.from({ length: (ROWS + 1) * 2 }, (_, i) => (
        <mesh key={i} ref={(m) => void (sides.current[i] = m)} raycast={() => {}}>
          <boxGeometry args={[1, 0.006, 0.02]} />
          <meshStandardMaterial color="#d5dde4" metalness={0.4} roughness={0.35} />
        </mesh>
      ))}
      {arrows.map((y) => (
        <group key={y}>
          <Push x={-0.15} y={y} long={0.07} />
          <Push x={0.15} y={y} long={0.07} turn={Math.PI} />
          {!crushed && <Push x={0.018} y={y + 0.018} long={0.034} color="#ffcf6b" />}
          {!crushed && <Push x={-0.018} y={y + 0.018} long={0.034} turn={Math.PI} color="#ffcf6b" />}
        </group>
      ))}
      <Say text="air: 1 atm" x={-0.2} y={0.1} size={0.032} />
      <Say text={crushed ? "ice water" : "water vapor"} x={crushed ? 0.2 : 0} y={crushed ? -0.115 : 0.112} size={0.032} />
    </>
  );
}
