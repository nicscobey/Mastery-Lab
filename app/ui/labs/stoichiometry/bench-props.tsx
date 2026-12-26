"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ACID } from "@/lib/labs/stoichiometry/constants";
import type { Bench, DishAt } from "@/lib/labs/stoichiometry/model";
import { SafetyGoggles } from "../equipment/goggles/model";
import { GOGGLES_PINCH } from "../equipment/goggles/index";
import { NEAR } from "../shell/hands/first-person";
import { hold } from "../shell/hands/holding";
import { Q, between, up, world, type Key } from "../shell/hands/keyframes";
import { usePick } from "../shell/pick";
import { labelTexture } from "../shell/stage/textures";
import { ACID_BOTTLE, DISH, DISH_SPOTS, HOT_PLATE, JAR, MAT, SPOTS } from "./bench-layout";
import { ACID_POWER, DISH_OUTLINE, DISH_PINCH, SCOOP_PINCH, TONGS_GRIP } from "./grips";

// The stoichiometry bench's own equipment: the evaporating dish and what's
// in it, the hot plate, the jar and its scoop, the acid bottle, the tongs
// and the cooling mat. Each is drawn from the bench as the model has it;
// what moves (the dish, a scoop, a squeeze, the goggles) plays when the bench
// changes, once the student's hand has hold of it (shell/hands/holding.ts).

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));
const ease = (t: number) => t * t * (3 - 2 * t);
const HIDDEN = <meshBasicMaterial visible={false} />;

const step01 = THREE.MathUtils.smoothstep;

/** What the bench already has but the student can't see yet: the hand is still bringing it. */
export const onItsWay = {
  powder: false,
  acid: false,
  dish: false,
  /** The hand is reaching for the dish or the goggles: the camera waits to see them taken (stoich-canvas.tsx). */
  reaching: { dish: false, goggles: false },
};

// ---------------------------------------------------------------- the dish

const DISH_PROFILE = v2(DISH_OUTLINE);
/** The glaze inside: blue, so white powder and salt show up in it. */
const GLAZE_PROFILE = v2([
  [0, 0.0043],
  [DISH.foot + 0.002, 0.0058],
  [DISH.r * 0.82 - 0.0033, DISH.h * 0.52],
  [DISH.r - 0.0034, DISH.h * 0.97],
]);
/** Inside, how wide the dish is at a height. */
const innerR = (y: number) => (y < DISH.h * 0.5 ? THREE.MathUtils.mapLinear(y, 0.0055, DISH.h * 0.5, DISH.foot + 0.004, DISH.r * 0.82 - 0.004) : THREE.MathUtils.mapLinear(y, DISH.h * 0.5, DISH.h, DISH.r * 0.82 - 0.004, DISH.r - 0.0024));
const levelOf = (mL: number) => 0.0062 + 0.0135 * Math.min(1, mL / 18);

const MOVE_S = 1.1;
/** The tongs, from where they lie to the dish (and back). */
const FETCH_S = 0.55;
/** How the dish goes from one place to another: up, over and down. */
export function EvaporatingDish({ bench, byTongs }: { bench: Bench; /** The last move was with the tongs. */ byTongs: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Group>(null);
  const tongs = useRef<THREE.Group>(null);
  const pick = usePick("dish", hit);
  const tongsPick = usePick("tongs", tongs);
  const move = useRef<{ from: THREE.Vector3; to: DishAt; t: number; byTongs: boolean }>({ from: DISH_SPOTS[bench.dishAt].clone(), to: bench.dishAt, t: 1, byTongs: false });
  /** 0: the tongs lie on the bench … 1: on the dish. */
  const fetched = useRef(0);
  const at = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const g = ref.current;
    const held = tongs.current;
    if (!g || !held) return;
    const step = Math.min(dt, 0.1);
    if (move.current.to !== bench.dishAt) move.current = { from: g.position.clone(), to: bench.dishAt, t: 0, byTongs };
    const now = move.current;
    const moving = now.t < 1;
    // The hand first; with the tongs, they go to the dish before it's lifted, and lie down again after.
    const carrying = moving && now.byTongs;
    const ready = carrying || fetched.current > 0 ? hold("tongs", TONGS_GRIP, held) : moving && hold("dish", DISH_PINCH, g);
    if (ready && (carrying || fetched.current > 0)) fetched.current = THREE.MathUtils.clamp(fetched.current + (carrying ? step : -step) / FETCH_S, 0, 1);
    const lifting = moving && ready && (!now.byTongs || fetched.current === 1);
    onItsWay.dish = moving && (now.to === "balance" ? now.t < 0.95 : !lifting);
    onItsWay.reaching.dish = moving && now.t === 0 && !lifting;
    if (lifting) now.t = Math.min(1, now.t + step / MOVE_S);
    const k = ease(now.t);
    g.position.lerpVectors(now.from, DISH_SPOTS[now.to], k);
    g.position.y += Math.sin(Math.PI * k) * 0.09;
    const f = ease(fetched.current);
    at.set(g.position.x + DISH.r + 0.004, g.position.y + DISH.h - 0.002, g.position.z + 0.012);
    held.position.lerpVectors(TONGS_REST, at, f);
    held.position.y += Math.sin(Math.PI * f) * 0.05;
    held.rotation.set(0, TONGS_YAW + (-0.35 - TONGS_YAW) * f, 0.42 * f);
  });
  return (
    <>
      <group ref={ref}>
        <group ref={hit} {...pick}>
          <mesh castShadow receiveShadow>
            <latheGeometry args={[DISH_PROFILE, 56]} />
            <meshPhysicalMaterial color="#fbfaf6" roughness={0.28} clearcoat={0.7} clearcoatRoughness={0.25} side={THREE.DoubleSide} />
          </mesh>
          <mesh receiveShadow>
            <latheGeometry args={[GLAZE_PROFILE, 56]} />
            <meshPhysicalMaterial color="#3f6f9f" roughness={0.3} clearcoat={0.6} clearcoatRoughness={0.3} side={THREE.DoubleSide} />
          </mesh>
          <Contents bench={bench} />
          <mesh position={[0, DISH.h / 2, 0]}>
            <cylinderGeometry args={[DISH.r + 0.006, DISH.foot + 0.012, DISH.h + 0.012, 20]} />
            {HIDDEN}
          </mesh>
        </group>
      </group>
      <group ref={tongs} position={TONGS_REST} rotation={[0, TONGS_YAW, 0]} {...tongsPick}>
        <TongsModel />
      </group>
    </>
  );
}

const BUBBLES = 90;
/** The powder, the liquid with its bubbles, and the salt as it dries. */
function Contents({ bench }: { bench: Bench }) {
  const liquid = useRef<THREE.Mesh>(null);
  const powder = useRef<THREE.Mesh>(null);
  const salt = useRef<THREE.Mesh>(null);
  const bubbles = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(() => Array.from({ length: BUBBLES }, (_, i) => ({ a: i * 2.399, r: Math.sqrt((i + 0.5) / BUBBLES), at: (i * 0.618) % 1, s: 0.7 + ((i * 7) % 10) / 14 })), []);
  const crust = useMemo(() => {
    // A flat, lumpy crust: a disk with its middle pushed up and down a little.
    const g = new THREE.CircleGeometry(1, 40, 0, Math.PI * 2).toNonIndexed();
    const ring = new THREE.RingGeometry(0.001, 1, 48, 10);
    const p = ring.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const [x, y] = [p.getX(i), p.getY(i)];
      const d = Math.hypot(x, y);
      p.setZ(i, (1 - d ** 4) * (0.1 + 0.05 * Math.sin(x * 17 + y * 5) + 0.05 * Math.sin(y * 23 - x * 9) + 0.03 * Math.sin(x * 41 + y * 37)));
    }
    ring.computeVertexNormals();
    g.dispose();
    return ring;
  }, []);
  useEffect(() => () => crust.dispose(), [crust]);
  const shown = useRef({ mL: bench.liquidML, powder: bench.carbonateG, fizz: 0 });
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  useFrame(({ clock }, dt) => {
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 6);
    const s = shown.current;
    if (!onItsWay.acid) s.mL += (bench.liquidML - s.mL) * k;
    if (!onItsWay.powder && !onItsWay.acid) s.powder += (bench.carbonateG - s.powder) * k;
    const boiling = bench.dishAt === "hotplate" && bench.plate !== "off" && bench.liquidML > 0 && bench.tempC > 80;
    const target = boiling ? (bench.plate === "high" ? 1 : 0.55) : onItsWay.acid ? 0 : Math.min(1, bench.fizz * 1.6);
    s.fizz += (target - s.fizz) * k;
    const y = levelOf(s.mL);
    const wet = s.mL > 0.05;
    if (liquid.current) {
      liquid.current.visible = wet;
      liquid.current.position.y = y;
      const r = innerR(y);
      liquid.current.scale.set(r, r, 1);
    }
    if (powder.current) {
      powder.current.visible = s.powder > 0.02;
      const w = 0.012 + 0.012 * Math.cbrt(s.powder / 2.5);
      powder.current.scale.set(w, (wet ? 0.004 : 0.014) * Math.cbrt(s.powder / 2.5), w);
    }
    if (salt.current) {
      // Crystals show at the edge as the last of the water goes.
      const dry = bench.saltG > 0 ? 1 - Math.min(1, s.mL / 3) : 0;
      salt.current.visible = dry > 0.02 && bench.dried ? true : dry > 0.02;
      const r = innerR(0.0085) * (0.75 + 0.2 * dry);
      salt.current.scale.set(r, r, 0.022 * Math.max(0.05, dry));
    }
    if (bubbles.current) {
      bubbles.current.visible = wet && s.fizz > 0.02;
      const r = innerR(y) * 0.93;
      seeds.forEach((b, i) => {
        const life = (clock.elapsedTime * (1.1 + b.s * 0.7) + b.at) % 1;
        const on = i / BUBBLES < s.fizz ? Math.sin(life * Math.PI) : 0;
        const size = 0.0024 * b.s * on;
        m4.makeScale(size, size, size).setPosition(Math.cos(b.a) * b.r * r, y + 0.0006 + 0.0012 * life, Math.sin(b.a) * b.r * r);
        bubbles.current!.setMatrixAt(i, m4);
      });
      bubbles.current.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <group>
      <mesh ref={powder} position={[0, 0.0045, 0]} castShadow>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#ffffff" roughness={1} />
      </mesh>
      <mesh ref={salt} position={[0, 0.0066, 0]} rotation={[-Math.PI / 2, 0, 0]} geometry={crust}>
        <meshStandardMaterial color="#ffffff" roughness={0.75} flatShading />
      </mesh>
      <mesh ref={liquid} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <circleGeometry args={[1, 48]} />
        <meshPhysicalMaterial color="#b9d8e8" transparent opacity={0.5} roughness={0.05} clearcoat={1} depthWrite={false} />
      </mesh>
      <instancedMesh ref={bubbles} args={[undefined, undefined, BUBBLES]} frustumCulled={false} renderOrder={3}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshPhysicalMaterial color="#ffffff" transparent opacity={0.8} roughness={0.1} clearcoat={1} />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------- tongs

const TONGS_REST = SPOTS.tongs.clone().add(new THREE.Vector3(-0.07, 0.006, 0.02));
const TONGS_YAW = 0.25;
/** Crucible tongs: the jaws at the origin, the handles along +x. */
function TongsModel() {
  const steel = <meshStandardMaterial color="#aeb6bd" metalness={0.9} roughness={0.3} />;
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          {/* Jaw, crossing at the pivot to the other side's handle */}
          <mesh position={[0.027, 0, s * 0.006]} rotation={[0, s * 0.22, 0]} castShadow>
            <boxGeometry args={[0.056, 0.004, 0.0045]} />
            {steel}
          </mesh>
          <mesh position={[0.1, 0, -s * 0.0095]} rotation={[0, s * 0.19, 0]} castShadow>
            <boxGeometry args={[0.1, 0.004, 0.0045]} />
            {steel}
          </mesh>
          <mesh position={[0.158, 0, -s * 0.02]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.0105, 0.0022, 10, 28]} />
            {steel}
          </mesh>
        </group>
      ))}
      <mesh position={[0.052, 0.001, 0]}>
        <cylinderGeometry args={[0.0045, 0.0045, 0.008, 16]} />
        {steel}
      </mesh>
      <mesh position={[0.08, 0.004, 0]}>
        <boxGeometry args={[0.18, 0.022, 0.07]} />
        {HIDDEN}
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- hot plate

export function HotPlate({ bench }: { bench: Bench }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("hotplate", ref);
  const on = bench.plate !== "off";
  const glow = useRef<THREE.MeshStandardMaterial>(null);
  const knob = useRef<THREE.Group>(null);
  const label = useMemo(() => labelTexture([{ text: "OFF   LOW   MED   HIGH", size: 58, weight: 800, color: "#f8fafc" }], { width: 900, height: 110, background: "#38424d" }), []);
  useEffect(() => () => label.dispose(), [label]);
  const turn = { off: 0.9, low: 0.3, medium: -0.3, high: -0.9 }[bench.plate];
  const heat = { off: 0, low: 0.25, medium: 0.5, high: 1 }[bench.plate];
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 5);
    if (glow.current) glow.current.emissiveIntensity += (heat * 0.45 - glow.current.emissiveIntensity) * k * 0.4;
    if (knob.current) knob.current.rotation.z += (turn - knob.current.rotation.z) * k;
  });
  const { w, d, h, top, r } = HOT_PLATE;
  const lost = Math.min(24, Math.round(bench.spatteredG * 220));
  return (
    <group position={SPOTS.hotplate}>
      <group ref={ref} {...pick}>
        <mesh position={[0, h / 2, 0.008]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#e6e9ec" roughness={0.45} />
        </mesh>
        <mesh position={[0, (h + top) / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[r, r, top - h, 56]} />
          <meshStandardMaterial ref={glow} color="#33383d" roughness={0.6} metalness={0.4} emissive="#ff4a14" emissiveIntensity={0} />
        </mesh>
        <mesh position={[0, h * 0.5, 0.008 + d / 2 + 0.0008]}>
          <planeGeometry args={[w * 0.94, h * 0.84]} />
          <meshStandardMaterial color="#38424d" roughness={0.6} />
        </mesh>
        <mesh position={[0, h * 0.8, 0.008 + d / 2 + 0.0014]}>
          <planeGeometry args={[0.112, 0.0137]} />
          <meshBasicMaterial map={label} toneMapped={false} />
        </mesh>
        <group ref={knob} position={[0, h * 0.38, 0.008 + d / 2 + 0.006]} rotation={[0, 0, turn]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.0145, 0.016, 0.012, 32]} />
            <meshStandardMaterial color="#111418" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.0085, 0.0064]}>
            <boxGeometry args={[0.0025, 0.011, 0.001]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
        <mesh position={[w * 0.36, h * 0.38, 0.008 + d / 2 + 0.0016]}>
          <circleGeometry args={[0.004, 20]} />
          <meshBasicMaterial color={on ? "#ff5a36" : "#5b2620"} toneMapped={false} />
        </mesh>
      </group>
      {/* Salt that jumped out of the dish */}
      {Array.from({ length: lost }, (_, i) => (
        <mesh key={i} position={[Math.cos(i * 2.4) * (DISH.r * 0.6 + (i % 5) * 0.006), top + 0.0006, Math.sin(i * 2.4) * (DISH.r * 0.6 + (i % 5) * 0.006)]}>
          <sphereGeometry args={[0.0011, 6, 5]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
      <Steam on={bench.dishAt === "hotplate" && on && bench.liquidML > 0 && bench.tempC > 70} strong={bench.plate === "high"} />
    </group>
  );
}

const PUFFS = 12;
function Steam({ on, strong }: { on: boolean; strong: boolean }) {
  const refs = useRef<(THREE.Sprite | null)[]>([]);
  const amount = useRef(0);
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(({ clock }, dt) => {
    amount.current += ((on ? (strong ? 0.42 : 0.26) : 0) - amount.current) * (1 - Math.exp(-Math.min(dt, 0.1) * 2));
    refs.current.forEach((s, i) => {
      if (!s) return;
      const t = (clock.elapsedTime * 0.32 + i / PUFFS) % 1;
      s.visible = amount.current > 0.01;
      s.position.set(Math.sin(i * 2.1 + t * 2) * 0.018, HOT_PLATE.top + DISH.h + t * 0.2, Math.cos(i * 3.3) * 0.015);
      s.scale.setScalar(0.025 + t * 0.07);
      s.material.opacity = amount.current * Math.sin(Math.PI * t);
    });
  });
  return (
    <>
      {Array.from({ length: PUFFS }, (_, i) => (
        <sprite key={i} ref={(s) => void (refs.current[i] = s)} raycast={() => {}} visible={false}>
          <spriteMaterial map={tex} transparent depthWrite={false} opacity={0} />
        </sprite>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- the jar and its scoop

const SCOOP_REST = SPOTS.jar.clone().add(new THREE.Vector3(0.012, JAR.h * 0.72, 0));
const SCOOP_OVER = new THREE.Vector3(0.012, DISH.h + 0.02, 0);
const OVER_DISH = new THREE.Vector3();
export function PowderJar({ formula, name, scoops, dishAt }: { formula: string; name: string; scoops: number; dishAt: DishAt }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("jar", ref);
  const tex = useMemo(
    () =>
      labelTexture(
        [
          { text: formula, size: 120, weight: 800, color: "#003260" },
          { text: name, size: name.length > 18 ? 40 : 54, weight: 600, color: "#003260" },
        ],
        { width: 600, height: 300 },
      ),
    [formula, name],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  const scoop = useRef<THREE.Group>(null);
  const load = useRef<THREE.Mesh>(null);
  /** The scoops shown so far, and how far through the next one (0 … 1). */
  const shown = useRef({ scoops, p: 0 });
  useFrame((_, dt) => {
    const g = scoop.current;
    if (!g) return;
    const s = shown.current;
    // A run opened partway, or begun again, isn't scooped out in front of the student.
    if (Math.abs(scoops - s.scoops) > 3) s.scoops = scoops;
    const left = scoops - s.scoops;
    if (left && hold("scoop", SCOOP_PINCH, g)) s.p += Math.min(dt, 0.1) / (Math.abs(left) > 1 ? 0.75 : 1.25);
    if (s.p >= 1) {
      s.p = 0;
      s.scoops += Math.sign(left);
    }
    // Out of the jar, over the dish, tip, and back (a scoop taken back runs the other way).
    const p = left < 0 ? 1 - s.p : s.p;
    const moving = s.p > 0;
    const over = DISH_SPOTS[dishAt];
    const there = !moving ? 0 : p < 0.42 ? ease(p / 0.42) : p < 0.68 ? 1 : 1 - ease((p - 0.68) / 0.32);
    g.position.lerpVectors(SCOOP_REST, OVER_DISH.copy(over).add(SCOOP_OVER), there);
    g.position.y += Math.sin(Math.PI * there) * 0.05 + there * 0.01;
    g.rotation.set(moving ? 1.1 * step01(p, 0.42, 0.52) * (1 - step01(p, 0.62, 0.7)) : 0, 0, THREE.MathUtils.lerp(1.05, 0.35, there));
    onItsWay.powder = left !== 0 && s.p < 0.5;
    if (load.current) load.current.visible = moving && p > 0.08 && p < 0.5;
  });
  return (
    <>
      <group position={SPOTS.jar}>
        <group ref={ref} {...pick}>
          <mesh position={[0, JAR.h * 0.32, 0]}>
            <cylinderGeometry args={[JAR.r - 0.002, JAR.r - 0.002, JAR.h * 0.6, 36]} />
            <meshStandardMaterial color="#fdfdfb" roughness={1} />
          </mesh>
          <mesh position={[0, JAR.h / 2, 0]} castShadow renderOrder={1}>
            <cylinderGeometry args={[JAR.r, JAR.r, JAR.h, 40, 1, true]} />
            <meshPhysicalMaterial color="#eef5f8" transparent opacity={0.28} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0, JAR.h, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[JAR.r, 0.002, 10, 40]} />
            <meshPhysicalMaterial color="#e2ebef" roughness={0.1} clearcoat={1} />
          </mesh>
          <mesh position={[0, JAR.h * 0.4, 0]}>
            <cylinderGeometry args={[JAR.r + 0.0008, JAR.r + 0.0008, JAR.h * 0.42, 40, 1, true, -0.9, 1.8]} />
            <meshStandardMaterial map={tex} roughness={0.7} />
          </mesh>
          <mesh position={[0, JAR.h * 0.6, 0]}>
            <cylinderGeometry args={[JAR.r + 0.008, JAR.r + 0.008, JAR.h * 1.3, 16]} />
            {HIDDEN}
          </mesh>
        </group>
      </group>
      <group ref={scoop} position={SCOOP_REST}>
        <mesh position={[0.045, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.0018, 0.0022, 0.08, 12]} />
          <meshStandardMaterial color="#b8c0c7" metalness={0.9} roughness={0.25} />
        </mesh>
        <mesh scale={[1.3, 0.55, 1]} rotation={[Math.PI, 0, 0]} castShadow>
          <sphereGeometry args={[0.0095, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#b8c0c7" metalness={0.9} roughness={0.25} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={load} visible={false} scale={[1.2, 0.5, 0.95]}>
          <sphereGeometry args={[0.009, 16, 10]} />
          <meshStandardMaterial color="#ffffff" roughness={1} />
        </mesh>
      </group>
    </>
  );
}

// ---------------------------------------------------------------- the acid

const SQUEEZE_MOL = (ACID.squeezeML / 1000) * ACID.molar;
/** It stays over the dish this long after a squeeze, in case there's another. */
const LINGER_S = 0.9;
/** Which way it tips: a little away from the student, so its tip and cap show beside the hand. */
const POUR = { yaw: 0.4, lean: 1.95 };
const DRIP = new THREE.Vector3(0.016, DISH.h + 0.022, 0);
const TIP = new THREE.Vector3();
export function AcidBottle({ acidMol, dishAt }: { acidMol: number; dishAt: DishAt }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("acid", ref);
  const body = useRef<THREE.Group>(null);
  const drops = useRef<(THREE.Mesh | null)[]>([]);
  /** How far over the dish it is (0 … 1), squeezes still to show, and seconds since the last one began and since it was last wanted. */
  const shown = useRef({ acidMol, over: 0, due: 0, t: 9, idle: 9 });
  const tex = useMemo(
    () =>
      labelTexture(
        [
          { text: "HCl", size: 130, weight: 800, color: "#8f1d1d" },
          { text: "hydrochloric acid", size: 48, weight: 700, color: "#8f1d1d" },
          { text: "1 squeeze = 0.0015 mol", size: 40, weight: 600, color: "#14202b" },
        ],
        { width: 560, height: 330 },
      ),
    [],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const step = Math.min(dt, 0.1);
    const s = shown.current;
    if (acidMol !== s.acidMol) {
      const more = Math.round((acidMol - s.acidMol) / SQUEEZE_MOL);
      s.acidMol = acidMol;
      // One at a time, or a few from a held button; not a whole run opened partway.
      if (more > 0 && more < 6) {
        s.due = Math.min(2, s.due + more);
        s.idle = 0;
      }
    }
    const wanted = s.due > 0 || s.idle < LINGER_S;
    const ready = (wanted || s.over > 0) && hold("acid", ACID_POWER, g);
    if (ready) s.over = THREE.MathUtils.clamp(s.over + (wanted ? step : -step) / 0.5, 0, 1);
    s.t += step;
    if (s.over === 1 && s.due > 0 && s.t > 0.2) {
      s.due -= 1;
      s.t = 0;
    }
    s.idle = s.due > 0 || s.over < 1 ? Math.min(s.idle, 0) : s.idle + step;
    if (!wanted) s.idle = LINGER_S;
    onItsWay.acid = s.due > 0 && s.over < 1;
    const { t } = s;
    const k = ease(s.over);
    const pouring = t < 0.5;
    // Tipped over the dish, its tip just above the rim.
    g.rotation.set(0, POUR.yaw * k, POUR.lean * k);
    const over = TIP.set(0, -ACID_BOTTLE.tip, 0).applyEuler(g.rotation).add(DISH_SPOTS[dishAt]).add(DRIP);
    g.position.lerpVectors(SPOTS.acid, over, k);
    g.position.y += Math.sin(Math.PI * k) * 0.03;
    const squeeze = Math.sin(Math.min(1, t / 0.35) * Math.PI);
    if (body.current) body.current.scale.set(1 - 0.16 * squeeze, 1, 1 + 0.06 * squeeze);
    drops.current.forEach((d, i) => {
      if (!d) return;
      const f = (t - 0.08 - i * 0.07) / 0.16;
      d.visible = pouring && f > 0 && f < 1;
      const p = DISH_SPOTS[dishAt];
      d.position.set(p.x + 0.016, p.y + DISH.h + 0.02 - f * f * 0.036, p.z);
    });
  });
  return (
    <>
      <group ref={ref} position={SPOTS.acid} {...pick}>
        <group ref={body}>
          <mesh position={[0, ACID_BOTTLE.h / 2, 0]} castShadow>
            <cylinderGeometry args={[ACID_BOTTLE.r, ACID_BOTTLE.r, ACID_BOTTLE.h, 36]} />
            <meshPhysicalMaterial color="#f3f5f4" roughness={0.45} clearcoat={0.3} />
          </mesh>
          <mesh position={[0, 0.052, 0]}>
            <cylinderGeometry args={[ACID_BOTTLE.r + 0.0006, ACID_BOTTLE.r + 0.0006, 0.05, 36, 1, true, -1.15, 2.3]} />
            <meshStandardMaterial map={tex} roughness={0.7} />
          </mesh>
        </group>
        <mesh position={[0, ACID_BOTTLE.h + 0.006, 0]} castShadow>
          <cylinderGeometry args={[0.0125, 0.0165, 0.013, 28]} />
          <meshStandardMaterial color="#b42318" roughness={0.5} />
        </mesh>
        <mesh position={[0, ACID_BOTTLE.h + 0.027, 0]} castShadow>
          <cylinderGeometry args={[0.0014, 0.0075, 0.03, 20]} />
          <meshStandardMaterial color="#b42318" roughness={0.5} />
        </mesh>
      </group>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} ref={(m) => void (drops.current[i] = m)} visible={false} raycast={() => {}}>
          <sphereGeometry args={[0.0021, 12, 10]} />
          <meshPhysicalMaterial color="#d8ecf6" roughness={0.05} clearcoat={1} />
        </mesh>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- the rest

export function CoolingMat() {
  const ref = useRef<THREE.Mesh>(null);
  const pick = usePick("mat", ref);
  return (
    <mesh ref={ref} {...pick} position={[SPOTS.mat.x, MAT.h / 2, SPOTS.mat.z]} castShadow receiveShadow>
      <boxGeometry args={[MAT.size, MAT.h, MAT.size]} />
      <meshStandardMaterial color="#5a6673" roughness={0.95} />
    </mesh>
  );
}

const LYING = world(SPOTS.goggles, Q(0, Math.PI - 0.5));
/** Off the bench, up in front of the face, and onto the eyes (camera space: the lens faces away). */
const PUT_ON: Key[] = [
  { t: 0, pose: LYING, curl: 1 },
  { t: 0.25, pose: world(up(LYING.p, 0.1), LYING.q), curl: 1 },
  { t: 0.75, pose: { p: new THREE.Vector3(0.01, -0.11, -0.42), q: Q(0, Math.PI), space: "camera" }, curl: 1 },
  { t: 1.15, pose: { p: new THREE.Vector3(0, -0.035, -0.15), q: Q(0, Math.PI), space: "camera" }, curl: 1 },
];
/** The goggles: on the bench, then put on. Goes after the camera, which they ride with at the end. */
export function Goggles({ worn, onWorn }: { worn: boolean; onWorn: () => void }) {
  const camera = useThree((s) => s.camera);
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("goggles", ref);
  const t = useRef(worn ? PUT_ON[3].t : 0);
  const a = useMemo(() => new THREE.Object3D(), []);
  const b = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const end = PUT_ON[3].t;
    if (!worn) t.current = 0;
    else if (t.current < end) {
      if (hold("goggles", GOGGLES_PINCH, g)) t.current += Math.min(dt, 0.1);
      if (t.current >= end) onWorn();
    }
    onItsWay.reaching.goggles = worn && t.current < 0.25;
    g.visible = t.current < end;
    const at = between(PUT_ON, t.current);
    for (const [key, out] of [[at.a, a], [at.b, b]] as const) {
      const { p, q, space } = key.pose as Exclude<Key["pose"], "idle">;
      if (space === "camera") {
        out.position.copy(p).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position);
        out.quaternion.copy(camera.quaternion).multiply(q);
      } else {
        out.position.copy(p);
        out.quaternion.copy(q);
      }
      out.scale.setScalar(space === "camera" ? NEAR : 1);
    }
    g.position.lerpVectors(a.position, b.position, at.k);
    g.quaternion.slerpQuaternions(a.quaternion, b.quaternion, at.k);
    g.scale.lerpVectors(a.scale, b.scale, at.k);
  });
  return (
    <group ref={ref} {...(worn ? {} : pick)}>
      <SafetyGoggles x={0} z={0} />
      <mesh position={[0, 0.03, 0]}>
        <boxGeometry args={[0.18, 0.06, 0.12]} />
        {HIDDEN}
      </mesh>
    </group>
  );
}
