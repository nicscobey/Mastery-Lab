"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { shells, type Counts, type Particle } from "@/lib/labs/atomic-structure/atoms";
import { ATOM_AT, DISHES, ELECTRON_R, NUCLEON_R, NUCLEUS_SLOTS, SHELL_R, nucleusOrder } from "./places";

// The model atom floating in the builder's window: a packed nucleus, and its
// electrons on rings (the shells, as the class notes draw them) or as a
// cloud. A particle that's added flies in from its dish. Each kind has its
// own color and its own mark (+ or −), so color is never the only sign.

export const COLORS: Record<Particle, string> = { p: "#d8433c", n: "#98a3ae", e: "#2f7fe6" };
const GOLD = "#ffb020";

/** A ball's skin: its color, with its sign facing front and back. */
function skin(what: Particle, color = COLORS[what]) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);
  if (what !== "n") {
    ctx.fillStyle = color === GOLD ? "#3a2600" : "#ffffff";
    for (const x of [128, 384]) {
      ctx.fillRect(x - 38, 118, 76, 20);
      if (what === "p") ctx.fillRect(x - 10, 90, 20, 76);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The three balls' shapes and materials, shared by the atom and the dishes. */
export function useParticles() {
  const made = useMemo(() => {
    const material = (what: Particle, color?: string) => new THREE.MeshPhysicalMaterial({ map: skin(what, color), roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25 });
    // Turned so a sign faces the student.
    const ball = (r: number) => new THREE.SphereGeometry(r, 28, 20);
    const nucleon = ball(NUCLEON_R);
    const gold = material("e", GOLD);
    gold.emissive = new THREE.Color(GOLD);
    gold.emissiveIntensity = 0.3;
    return { geometry: { p: nucleon, n: nucleon, e: ball(ELECTRON_R) }, material: { p: material("p"), n: material("n"), e: material("e") }, gold };
  }, []);
  useEffect(
    () => () => {
      made.geometry.p.dispose();
      made.geometry.e.dispose();
      for (const m of [...Object.values(made.material), made.gold]) {
        m.map?.dispose();
        m.dispose();
      }
    },
    [made],
  );
  return made;
}
export type ParticleKit = ReturnType<typeof useParticles>;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function AtomModel({ counts, kit, cloud, gold }: { counts: Counts; kit: ParticleKit; cloud: boolean; /** The outermost electrons glow. */ gold: boolean }) {
  const order = useMemo(() => nucleusOrder(counts.p, counts.n), [counts.p, counts.n]);
  const inShells = useMemo(() => shells(counts.e), [counts.e]);
  const still = useMemo(() => reducedMotion(), []);
  /** Where each electron sits: its shell and its place on it. */
  const seats = useMemo(() => inShells.flatMap((m, shell) => Array.from({ length: m }, (_, i) => ({ shell, turn: (i / m) * Math.PI * 2 }))), [inShells]);
  return (
    <group position={ATOM_AT}>
      {(["p", "n"] as const).flatMap((what) =>
        order[what].map((slot, i) => <Ball key={`${what}${i}`} what={what} kit={kit} still={still} to={(out) => out.copy(NUCLEUS_SLOTS[slot]).sub(order.middle)} />),
      )}
      {!cloud &&
        inShells.map((_, i) => (
          <mesh key={i}>
            <torusGeometry args={[SHELL_R[i], 0.0011, 8, 96]} />
            <meshBasicMaterial color={gold && i === inShells.length - 1 ? GOLD : "#8fb6dc"} toneMapped={false} />
          </mesh>
        ))}
      {!cloud &&
        seats.map((seat, i) => (
          <Ball
            key={`e${i}`}
            what="e"
            kit={kit}
            still={still}
            gold={gold && seat.shell === inShells.length - 1}
            to={(out, t) => {
              // Each shell turns slowly, slow enough to count; the first electron starts at the top.
              const a = Math.PI / 2 - seat.turn - (still ? 0 : t * 0.1 * (seat.shell % 2 ? -1 : 1));
              return out.set(Math.cos(a) * SHELL_R[seat.shell], Math.sin(a) * SHELL_R[seat.shell], 0);
            }}
          />
        ))}
      {cloud && inShells.map((m, i) => <Haze key={i} electrons={m} radius={SHELL_R[i]} gold={gold && i === inShells.length - 1} />)}
    </group>
  );
}

const at = new THREE.Vector3();

/** One particle, gliding to where it belongs from its dish. */
function Ball({ what, kit, to, still, gold = false }: { what: Particle; kit: ParticleKit; to: (out: THREE.Vector3, t: number) => THREE.Vector3; still: boolean; gold?: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const born = useRef(true);
  useFrame(({ clock }, dt) => {
    const m = ref.current;
    if (!m) return;
    to(at, clock.elapsedTime);
    if (born.current) {
      born.current = false;
      if (still) m.position.copy(at);
      else m.position.copy(DISHES[what]).setY(0.04).sub(ATOM_AT);
      m.visible = true;
    }
    m.position.lerp(at, still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 7));
  });
  return <mesh ref={ref} geometry={kit.geometry[what]} material={gold ? kit.gold : kit.material[what]} rotation={[0, -Math.PI / 2, 0]} visible={false} />;
}

/** A shell as a cloud: dots where its electrons might be found. */
function Haze({ electrons, radius, gold }: { electrons: number; radius: number; gold: boolean }) {
  const geometry = useMemo(() => {
    const n = 220 * electrons;
    const p = new Float32Array(n * 3);
    // Seeded by the dot's own number, so the cloud doesn't jump when the page redraws.
    const r = (i: number) => {
      const s = Math.sin(i * 127.1 + radius * 9871) * 43758.5453;
      return s - Math.floor(s);
    };
    for (let i = 0; i < n; i += 1) {
      const z = r(i * 4) * 2 - 1;
      const a = r(i * 4 + 1) * Math.PI * 2;
      const d = radius + (r(i * 4 + 2) + r(i * 4 + 3) - 1) * 0.02;
      const flat = Math.sqrt(1 - z * z);
      // Kept in front of the window's back.
      p.set([Math.cos(a) * flat * d, Math.sin(a) * flat * d, Math.max(-0.02, z * d * 0.5)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, [electrons, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <points geometry={geometry}>
      <pointsMaterial color={gold ? GOLD : "#7db4f0"} size={0.0022} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
    </points>
  );
}
