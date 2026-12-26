"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Bench } from "@/lib/labs/mole-conversions/model";
import { SUBSTANCES, formulaOf, type Substance, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { glows } from "../guided/things";
import { hold } from "../shell/hands/holding";
import { SCOOP_HOLD } from "../shell/hologram/grips";
import { hands } from "../shell/hologram/hands";
import { useGlass } from "../shell/stage/materials";
import type { Quality } from "../shell/stage/quality";
import { labelTexture } from "../shell/stage/textures";
import { BALANCE_SIZE, BOAT, BOAT_AREA, JAR, JAR_SPOTS, ON_PAD, PAN, heapOf } from "./places";

// The jars, the weigh boat, what's in it, and the scoop that carries it.

/** The same "random" numbers every time, so a pile doesn't shimmer as it's redrawn. */
const steady = (n: number) => {
  const x = Math.sin(n * 91.7 + 13.1) * 9301.33;
  return x - Math.floor(x);
};

// ---------------------------------------------------------------- the boat

export function Boat({ children }: { children: React.ReactNode }) {
  const walls = useMemo(() => {
    const g = new THREE.CylinderGeometry((BOAT.top / 2) * Math.SQRT2, (BOAT.bottom / 2) * Math.SQRT2, BOAT.h, 4, 1, true);
    g.rotateY(Math.PI / 4);
    g.translate(0, BOAT.h / 2, 0);
    return g;
  }, []);
  useEffect(() => () => walls.dispose(), [walls]);
  return (
    <group>
      <mesh geometry={walls} castShadow receiveShadow>
        <meshStandardMaterial {...glows("#e3ebf3")} emissiveIntensity={0.25} roughness={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.0008, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[BOAT.bottom, BOAT.bottom]} />
        <meshStandardMaterial {...glows("#d8e2ec")} emissiveIntensity={0.2} roughness={0.5} />
      </mesh>
      {children}
    </group>
  );
}

/** The sample in the boat. */
export function Pile({ of, grams }: { of: Substance; grams: number }) {
  const mL = grams / of.bulk;
  if (of.form === "liquid") {
    const deep = Math.max(0.0012, (mL * 1e-6) / BOAT_AREA);
    const wide = BOAT.bottom + ((BOAT.top - BOAT.bottom) * deep) / BOAT.h - 0.0015;
    return (
      <mesh position={[0, 0.001 + deep / 2, 0]} renderOrder={1}>
        <boxGeometry args={[wide, deep, wide]} />
        <meshPhysicalMaterial color="#5fb0e6" transparent opacity={0.62} roughness={0.04} clearcoat={1} depthWrite={false} />
      </mesh>
    );
  }
  return <Heap of={of} mL={mL} />;
}

const GRID = 28;
function Heap({ of, mL }: { of: Substance; mL: number }) {
  const pellets = of.form === "pellets";
  const surface = useMemo(() => {
    const { r, h, level } = heapOf(mL);
    const wide = BOAT.bottom - 0.002 + ((BOAT.top - BOAT.bottom) * level) / BOAT.h;
    const at = (x: number, z: number) => {
      const d = Math.hypot(x, z) / r;
      // Rounded at the top and spread at the foot, as a heap settles.
      return level + (d < 1 ? h * (0.5 + 0.5 * Math.cos(Math.PI * d)) * 1.15 : 0);
    };
    const g = new THREE.PlaneGeometry(wide, wide, GRID, GRID);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i += 1) {
      const y = at(p.getX(i), p.getZ(i));
      p.setY(i, y > 0.0004 ? 0.001 + y + (steady(i) - 0.5) * (pellets ? 0.0006 : 0.0011) : 0.0002);
    }
    g.computeVertexNormals();
    // Pellets lie all over it.
    const grain = 0.0021;
    const spots: THREE.Vector3[] = [];
    if (pellets) {
      const reach = level > 0.0008 ? wide / 2 - grain : r * 0.92;
      const count = Math.min(520, Math.max(3, Math.round((reach * reach * 4) / (grain * grain * 3.2))));
      for (let i = 0; spots.length < count && i < count * 3; i += 1) {
        const x = (steady(i * 2 + 1) * 2 - 1) * reach;
        const z = (steady(i * 2 + 2) * 2 - 1) * reach;
        if (level <= 0.0008 && Math.hypot(x, z) > reach) continue;
        spots.push(new THREE.Vector3(x, 0.001 + at(x, z) + grain * 0.35, z));
      }
    }
    return { g, spots, grain };
  }, [mL, pellets]);
  useEffect(() => () => surface.g.dispose(), [surface]);
  return (
    <group>
      <mesh geometry={surface.g} castShadow receiveShadow>
        <meshStandardMaterial {...glows(of.color)} emissiveIntensity={0.3} roughness={pellets ? 0.6 : 0.95} metalness={pellets ? 0.4 : 0} />
      </mesh>
      {pellets && <Grains spots={surface.spots} size={surface.grain} color={of.color} />}
    </group>
  );
}

const MOST_GRAINS = 520;
function Grains({ spots, size, color }: { spots: THREE.Vector3[]; size: number; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    spots.forEach((s, i) => {
      const k = size * (0.8 + steady(i + 7) * 0.45);
      m.compose(s, q.setFromEuler(e.set(steady(i) * 6, steady(i + 3) * 6, 0)), new THREE.Vector3(k, k * 0.8, k));
      mesh.setMatrixAt(i, m);
    });
    mesh.count = spots.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots, size]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, MOST_GRAINS]} castShadow frustumCulled={false}>
      <sphereGeometry args={[1, 10, 8]} />
      <meshStandardMaterial {...glows(color)} emissiveIntensity={0.3} roughness={0.32} metalness={0.6} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------- the jars

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
const FULL = JAR.h * 0.68;

/** One jar, standing on its pad. */
export function Jar({ of, quality }: { of: Substance; quality: Quality }) {
  const glass = useGlass(quality, 0.003);
  const { r, h } = JAR;
  const profile = useMemo(() => v2([[r - 0.003, 0], [r, 0.003], [r, h * 0.84], [r * 0.88, h * 0.92], [r * 0.88, h], [r * 0.83, h], [r * 0.83, h * 0.92]]), [r, h]);
  const label = useMemo(
    () => labelTexture([{ text: formulaOf(of), size: 118, weight: 800, color: "#003260" }, { text: of.name, size: of.name.length > 12 ? 50 : 60, weight: 600, color: "#003260" }], { width: 560, height: 300 }),
    [of],
  );
  useEffect(() => () => label.dispose(), [label]);
  const top = useMemo(
    () => (of.form === "pellets" ? Array.from({ length: 150 }, (_, i) => new THREE.Vector3().setFromCylindricalCoords(Math.sqrt(steady(i * 2)) * (r - 0.006), steady(i * 2 + 1) * Math.PI * 2, 0).setY(FULL + steady(i + 40) * 0.0015)) : []),
    [of.form, r],
  );
  return (
    <group>
      <group>
        <mesh position={[0, 0.003 + (FULL - 0.003) / 2, 0]} renderOrder={of.form === "liquid" ? 1 : 0} castShadow={of.form !== "liquid"}>
          <cylinderGeometry args={[r - 0.0032, r - 0.0032, FULL - 0.003, 40]} />
          {of.form === "liquid" ? <meshPhysicalMaterial color="#8cc8ee" transparent opacity={0.45} roughness={0.04} depthWrite={false} /> : <meshStandardMaterial {...glows(of.color)} emissiveIntensity={0.3} roughness={0.9} metalness={of.form === "pellets" ? 0.3 : 0} />}
        </mesh>
        {of.form === "pellets" && <Grains spots={top} size={0.0024} color={of.color} />}
        <mesh material={glass} castShadow>
          <latheGeometry args={[profile, 48]} />
        </mesh>
      </group>
      <mesh position={[0, h * 0.4, 0]} renderOrder={2}>
        <cylinderGeometry args={[r + 0.0006, r + 0.0006, h * 0.52, 48, 1, true, -0.78, 1.56]} />
        <meshBasicMaterial map={label} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- the scoop

const TRIP_S = 0.55;
/** How big a bowl each size has. */
const BOWL = { scoop: 0.9, spoon: 0.6, pinch: 0.36 } as const;

/** Carries (in the student's hand) what was just added from its jar to the boat (or back). Adding faster than it can go, it finishes the trip it's on. */
export function Scoop({ bench, jars }: { bench: Bench; jars: readonly SubstanceId[] }) {
  const group = useRef<THREE.Group>(null);
  const trip = useRef<{ from: THREE.Vector3; to: THREE.Vector3; bowl: number; at: number } | null>(null);
  const seen = useRef(bench.moves);
  const load = useRef<THREE.MeshStandardMaterial>(null);
  const bowl = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const { last, moves } = bench;
    if (moves !== seen.current) {
      seen.current = moves;
      // Carried there by hand already.
      const byHand = hands.dropped !== null;
      hands.dropped = null;
      const i = last ? jars.indexOf(last.of) : -1;
      if (last && i >= 0 && !trip.current && !byHand) {
        const jar = JAR_SPOTS[i].clone().setY(JAR_SPOTS[i].y + ON_PAD + JAR.h + 0.012);
        const boat = PAN.clone().setY(PAN.y + 0.045 * BALANCE_SIZE);
        trip.current = { from: last.by === 1 ? jar : boat, to: last.by === 1 ? boat : jar, bowl: BOWL[last.size], at: 0 };
        load.current?.color.set(SUBSTANCES[last.of].color);
      }
    }
    const g = group.current;
    const t = trip.current;
    if (!g) return;
    g.visible = t !== null;
    if (!t) return;
    if (hold("scoop", SCOOP_HOLD, g)) t.at += Math.min(dt, 0.1) / TRIP_S;
    const k = Math.min(1, t.at);
    const e = k * k * (3 - 2 * k);
    g.position.lerpVectors(t.from, t.to, e);
    g.position.y += Math.sin(Math.PI * e) * 0.05;
    // Level on the way, tipped at the end.
    g.rotation.set(-Math.max(0, k - 0.75) * 4.4, 0, 0);
    sizeBowl(bowl.current, t.bowl);
    if (k >= 1) trip.current = null;
  });
  return (
    <group ref={group} visible={false}>
      <ScoopShape bowl={bowl} load={<meshStandardMaterial ref={load} roughness={0.8} />} />
    </group>
  );
}

/** The scoop in the student's hand, with some in it. */
export const LoadedScoop = ({ color }: { color: string }) => <ScoopShape load={<meshStandardMaterial {...glows(color)} emissiveIntensity={0.3} roughness={0.8} />} />;

/** A smaller bowl, still on the end of the same handle. */
function sizeBowl(g: THREE.Group | null, size: number) {
  g?.scale.setScalar(size);
  g?.position.set(0.016 * (1 - size), 0, 0);
}

function ScoopShape({ load, bowl }: { load: React.ReactNode; bowl?: React.Ref<THREE.Group> }) {
  const steel = <meshStandardMaterial {...glows("#c3c8cc")} emissiveIntensity={0.25} metalness={0.6} roughness={0.3} side={THREE.DoubleSide} />;
  return (
    <>
      <group ref={bowl}>
        <mesh>
          <sphereGeometry args={[0.017, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
          {steel}
        </mesh>
        <mesh position={[0, -0.001, 0]} scale={[1, 0.4, 1]}>
          <sphereGeometry args={[0.0162, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          {load}
        </mesh>
      </group>
      {/* The handle, to the right: the student's right hand has it. */}
      <mesh position={[0.05, 0.007, 0]} rotation={[0, 0, Math.PI / 2 + 0.2]}>
        <capsuleGeometry args={[0.0028, 0.07, 6, 12]} />
        {steel}
      </mesh>
    </>
  );
}
