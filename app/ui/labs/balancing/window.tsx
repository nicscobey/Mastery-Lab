"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { pieceText, pretty, speciesOf, type PieceId } from "@/lib/labs/balancing/chem";
import type { Stage } from "@/lib/labs/balancing/stage";
import { CAPTION_Y, layoutOf, sizeOf, type Ball, type Layout } from "@/lib/labs/balancing/window";
import { reducedMotion } from "../guided/parts";
import { colorOf, inkOf } from "./layout";

// The plan in the viewer's window: solid atoms on the left, outlines on the
// right, written like the equation. lib/labs/balancing/window.ts says where
// everything is; here the atoms move there.

/** One picture per text, kept: there can be a hundred balls, but only a few kinds. */
const signs = new Map<string, THREE.SpriteMaterial>();
function signOf(text: string, color: string, halo: string | null, opacity = 1): THREE.SpriteMaterial {
  const key = `${text} ${color} ${halo} ${opacity}`;
  const known = signs.get(key);
  if (known) return known;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.font = "700 92px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = 16;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 256, 68, 480);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 256, 68, 480);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const made = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, opacity });
  signs.set(key, made);
  return made;
}
/** `size`: the letters' line height. */
export function Text({ text, x = 0, y = 0, z, size, color = "#ffffff", halo = null, opacity = 1 }: { text: string; x?: number; y?: number; z: number; size: number; color?: string; halo?: string | null; opacity?: number }) {
  return <sprite position={[x, y, z]} scale={[size * 4, size, 1]} material={signOf(text, color, halo, opacity)} raycast={() => {}} renderOrder={4} />;
}

const sphere = new THREE.SphereGeometry(1, 28, 20);
const disc = new THREE.CircleGeometry(1, 40);
const ring = new THREE.RingGeometry(0.86, 1, 40);
const thinRing = new THREE.RingGeometry(0.93, 1, 40);
const solid = new Map<PieceId, THREE.Material>();
const solidOf = (p: PieceId) => {
  if (!solid.has(p)) solid.set(p, new THREE.MeshPhysicalMaterial({ color: colorOf(p), roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
  return solid.get(p)!;
};
const hollow = new THREE.MeshBasicMaterial({ color: "#2c4763", transparent: true, opacity: 0.55, depthWrite: false });
const line = new THREE.MeshBasicMaterial({ color: "#dbe8f5", toneMapped: false });
const alarm = new THREE.MeshBasicMaterial({ color: "#ffc02e", toneMapped: false });

/** An atom, or a group as one ball, with its letters. */
export function Atom({ piece, r }: { piece: PieceId; r: number }) {
  const size = sizeOf(piece) * r;
  return (
    <>
      <mesh geometry={sphere} material={solidOf(piece)} scale={size * 0.97} castShadow />
      <Text text={pieceText(piece)} z={size * 1.12} size={size * (piece.length > 2 ? 1.0 : 1.3)} color={inkOf(piece)} />
    </>
  );
}

/** The whole plan. The equation it's for never changes while it's mounted: a new one gets a new key. */
export function PlanWindow({ stage }: { stage: Stage }) {
  const { eq, n, ran } = stage;
  const layout = useMemo(() => layoutOf(eq, n), [eq, n]);
  return (
    <>
      {speciesOf(eq).map((s, i) => (
        <Text key={i} text={`${n[i] === 1 ? "" : `${n[i]} `}${pretty(s.formula)}`} x={layout.columns[i]} y={CAPTION_Y} z={0.004} size={0.029} halo="#22384f" />
      ))}
      {layout.pluses.map((x, i) => (
        <Text key={i} text="+" x={x} y={CAPTION_Y} z={0.004} size={0.028} halo="#22384f" />
      ))}
      <Text text="→" y={CAPTION_Y} z={0.004} size={0.034} halo="#22384f" />
      <mesh position={[0, -0.02, -0.02]}>
        <planeGeometry args={[0.0016, 0.24]} />
        <meshBasicMaterial color="#dbe8f5" transparent opacity={0.45} />
      </mesh>
      {layout.outlines.map((o, i) => (
        <group key={i} position={[o.x, o.y, -0.012]}>
          <mesh geometry={disc} material={hollow} scale={sizeOf(o.piece) * layout.r} />
          <mesh geometry={ran && !o.filled ? ring : thinRing} material={ran && !o.filled ? alarm : line} scale={sizeOf(o.piece) * layout.r} position={[0, 0, 0.0006]} />
          <Text text={pieceText(o.piece)} z={0.001} size={sizeOf(o.piece) * layout.r * (o.piece.length > 2 ? 0.95 : 1.15)} color="#dbe8f5" opacity={0.75} />
        </group>
      ))}
      {layout.balls.map((b, i) => (
        <Flying key={b.key} ball={b} order={i / layout.balls.length} layout={layout} ran={ran} />
      ))}
      <group>
        <Text text="reactants" x={-0.144} y={0.147} z={0.004} size={0.0165} />
        <Text text="products" x={0.144} y={0.147} z={0.004} size={0.0165} />
      </group>
    </>
  );
}

const FLIGHT = 1.1;
const STAGGER = 0.9;
/** One atom: it glides to its place on the left, and when the reaction runs, across to its outline. */
function Flying({ ball, order, layout, ran }: { ball: Ball; order: number; layout: Layout; ran: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const clock = useRef(0);
  const still = useMemo(() => reducedMotion(), []);
  const to = ran && ball.to !== null ? layout.outlines[ball.to] : null;
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    clock.current = ran ? clock.current + Math.min(dt, 0.05) : 0;
    const t = still ? 1 : THREE.MathUtils.clamp((clock.current - order * STAGGER) / FLIGHT, 0, 1);
    if (to) {
      const e = t * t * (3 - 2 * t);
      g.position.set(ball.x + (to.x - ball.x) * e, ball.y + (to.y - ball.y) * e + Math.sin(e * Math.PI) * 0.018, Math.sin(e * Math.PI) * 0.03);
    } else {
      const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 11);
      g.position.set(g.position.x + (ball.x - g.position.x) * k, g.position.y + (ball.y - g.position.y) * k, 0);
    }
    if (halo.current) {
      // Nowhere to go: said once the others have gone.
      halo.current.visible = ran && ball.to === null && (still || clock.current > STAGGER + FLIGHT * 0.6);
      halo.current.scale.setScalar(sizeOf(ball.piece) * layout.r * (still ? 1.35 : 1.35 + Math.sin(clock.current * 5) * 0.08));
    }
  });
  return (
    // Placed by hand above: a position here would be set again on every redraw.
    <group ref={ref} onUpdate={(g) => !g.userData.placed && (g.position.set(ball.x, ball.y, 0), (g.userData.placed = true))}>
      <Atom piece={ball.piece} r={layout.r} />
      <mesh ref={halo} geometry={ring} material={alarm} visible={false} position={[0, 0, 0.002]} />
    </group>
  );
}
