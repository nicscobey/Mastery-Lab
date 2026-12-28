"use client";

import { QuadraticBezierLine } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useSyncExternalStore, type ComponentRef } from "react";
import * as THREE from "three";
import type { ToolId } from "@/lib/labs/investigation/bench";
import { BEAKER_250, BEAKER_POWER, beakerLevelY } from "../equipment/beaker/index";
import { Beaker } from "../equipment/beaker/model";
import { BALANCE } from "../equipment/balance/index";
import { WASH_BOTTLE_POWER } from "../equipment/wash-bottle/index";
import { WashBottle } from "../equipment/wash-bottle/model";
import type { FittedGrip } from "../shell/hands/grips";
import { usePick } from "../shell/pick";
import type { Quality } from "../shell/stage/quality";
import { labelTexture } from "../shell/stage/textures";
import { ACID_BOTTLE } from "../stoichiometry/bench-layout";
import { ACID_POWER, SCOOP_PINCH } from "../stoichiometry/grips";
import { STICK, UPRIGHT, addHandle, between, didShow, ease, levels, playing, reducedMotion, scene, trip } from "./scene";
import { bubbleMaterial, flameMaterial } from "./soft";

// Everything on the investigation's bench: the jar, the beakers and what's
// in them, and every tool for all six tests. Each one draws what scene.ts
// says is there and plays its own part of the action playing now.

type LabelLine = Parameters<typeof labelTexture>[0][number];
type LabelOptions = Parameters<typeof labelTexture>[1];
type Curve = ComponentRef<typeof QuadraticBezierLine>;

const V = (x: number, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Where everything stands (bench top y = 0). */
export const AT = {
  beaker: V(0, 0.004, 0.08),
  jar: V(-0.13, 0, 0.12),
  water: V(-0.105, 0, -0.06),
  rod: V(-0.055, 0.006, 0.19),
  stand: V(0.11, 0, -0.1),
  acid: V(0.187, 0, -0.1),
  carbonate: V(0.236, 0, -0.1),
  tester: V(0.318, 0, -0.06),
  burner: V(0.435, 0, -0.03),
  wire: V(0.255, 0.005, 0.13),
  balance: V(-0.34, 0, -0.04),
};
const PAN = AT.balance.clone().add(V(-0.018, BALANCE.pan.top, BALANCE.pan.z));
const DISH = AT.balance.clone().add(V(0.039, BALANCE.pan.top, BALANCE.pan.z + 0.012));
const CATCH = AT.stand.clone().add(V(0, 0.006, 0));
const USED = V(0.045, 0, -0.1);
const FUNNEL_Y = 0.118;
const FLAME = AT.burner.clone().add(V(0, 0.128, 0));
const { rInner, h: BH } = BEAKER_250;
const HIDDEN = <meshBasicMaterial visible={false} />;

const useScene = () => useSyncExternalStore(scene.subscribe, scene.get, scene.get);
/** Tells the hand where to hold a tool. */
function useHandle(id: string, ref: React.RefObject<THREE.Group | null>, grip: FittedGrip, at?: THREE.Vector3, turn?: THREE.Quaternion) {
  useEffect(() => (ref.current ? addHandle(id, { grip, thing: ref.current, at, turn }) : undefined));
}

const BUBBLES = 150;
const SEEDS = Array.from({ length: BUBBLES }, (_, i) => ({ a: i * 2.399, r: Math.sqrt((i * 0.7548) % 1), at: (i * 0.618) % 1, s: 0.6 + ((i * 7) % 10) / 12 }));
/** The liquid, and (in the beaker in use) the powder, the bubbles and any new solid. */
function Inside({ which }: { which: "main" | "caught" }) {
  const liquid = useRef<THREE.Mesh>(null),
    mat = useRef<THREE.MeshPhysicalMaterial>(null),
    heap = useRef<THREE.Mesh>(null),
    solid = useRef<THREE.Mesh>(null),
    cloud = useRef<THREE.Mesh>(null),
    cloudMat = useRef<THREE.MeshBasicMaterial>(null),
    bubbles = useRef<THREE.InstancedMesh>(null);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const bubbleMat = useMemo(() => bubbleMaterial(), []);
  useEffect(() => () => bubbleMat.dispose(), [bubbleMat]);
  const clear = useMemo(() => new THREE.Color("#bcdcf0"), []),
    milky = useMemo(() => new THREE.Color("#ffffff"), []);
  useFrame(({ clock }) => {
    const mL = levels[which],
      top = beakerLevelY(mL),
      deep = top - BEAKER_250.floor,
      wet = mL > 0.6;
    const here = which === "caught" ? levels.stand > 0.5 : levels.stand < 0.5;
    const haze = here ? Math.max(levels.haze, levels.solid * 0.35) : 0;
    if (liquid.current && mat.current) {
      liquid.current.visible = wet;
      liquid.current.scale.y = Math.max(0.001, deep);
      liquid.current.position.y = BEAKER_250.floor + deep / 2;
      mat.current.color.copy(clear).lerp(milky, Math.min(1, haze * 1.6));
      mat.current.opacity = 0.42 + haze * 0.55;
    }
    if (heap.current) {
      const k = which === "main" ? levels.heap : 0;
      heap.current.visible = k > 0.01;
      heap.current.scale.set(0.024 * Math.cbrt(k) + (wet ? 0.005 : 0), 0.013 * Math.cbrt(k) * (wet ? 0.75 : 1), 0.024 * Math.cbrt(k) + (wet ? 0.005 : 0));
    }
    const s = here ? levels.solid : 0;
    if (solid.current) {
      solid.current.visible = s > 0.02;
      solid.current.scale.y = 0.02 * s + 0.0001;
      solid.current.position.y = BEAKER_250.floor + 0.0003 + 0.01 * s;
    }
    if (cloud.current && cloudMat.current) {
      cloud.current.visible = s > 0.02 && wet;
      cloud.current.scale.y = Math.max(0.001, deep * 0.98);
      cloud.current.position.y = BEAKER_250.floor + deep / 2;
      cloudMat.current.opacity = 0.5 * s;
    }
    if (bubbles.current) {
      const f = here && wet ? levels.fizz : 0,
        calm = reducedMotion();
      bubbles.current.visible = f > 0.02;
      if (f > 0.02) {
        SEEDS.forEach((b, i) => {
          const life = calm ? b.at : (clock.elapsedTime * (0.7 + b.s * 0.6) + b.at) % 1;
          const size = i / BUBBLES < f ? 0.0017 * b.s * Math.min(1, life * 4) : 0,
            r = b.r * rInner * 0.9;
          const y = Math.min(top + 0.002 * b.s, BEAKER_250.floor + 0.002 + life * 1.35 * deep);
          m4.makeScale(size, size, size).setPosition(Math.cos(b.a) * r, y, Math.sin(b.a) * r);
          bubbles.current!.setMatrixAt(i, m4);
        });
        bubbles.current.instanceMatrix.needsUpdate = true;
      }
    }
  });
  return (
    <group>
      <mesh ref={heap} position={[0, BEAKER_250.floor + 0.0004, 0]}>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#ffffff" roughness={1} emissive="#ffffff" emissiveIntensity={0.12} />
      </mesh>
      <mesh ref={solid}>
        <cylinderGeometry args={[rInner - 0.001, rInner - 0.001, 1, 40]} />
        <meshStandardMaterial color="#ffffff" roughness={1} emissive="#ffffff" emissiveIntensity={0.12} />
      </mesh>
      <mesh ref={cloud} renderOrder={2} raycast={() => {}}>
        <cylinderGeometry args={[rInner - 0.0012, rInner - 0.0012, 1, 36]} />
        <meshBasicMaterial ref={cloudMat} color="#f6f8fa" transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={liquid} renderOrder={1}>
        <cylinderGeometry args={[rInner - 0.0002, rInner - 0.0002, 1, 40]} />
        <meshPhysicalMaterial ref={mat} transparent opacity={0.42} roughness={0.05} depthWrite={false} />
      </mesh>
      <instancedMesh ref={bubbles} args={[undefined, undefined, BUBBLES]} frustumCulled={false} renderOrder={3} raycast={() => {}}>
        <sphereGeometry args={[1, 12, 10]} />
        <primitive object={bubbleMat} attach="material" />
      </instancedMesh>
    </group>
  );
}

export function Beakers({ quality }: { quality: Quality }) {
  const S = useScene(),
    a = useRef<THREE.Group>(null),
    c = useRef<THREE.Group>(null);
  const weigh = S.testing && S.test === "weigh",
    inTest = S.testing;
  useHandle("filter", a, BEAKER_POWER);
  useHandle("catch", c, BEAKER_POWER);
  useFrame(() => {
    if (!a.current || !c.current) return;
    const filtered = inTest && didShow("filter");
    if (weigh) {
      a.current.position.copy(PAN);
      a.current.rotation.z = 0;
    } else if (!filtered) {
      a.current.position.copy(AT.beaker);
      a.current.rotation.z = 0;
    } else {
      const go = between("filter", 0, 0.8),
        back = between("filter", 2, 2.7),
        over = CATCH.clone().add(V(-0.052, FUNNEL_Y + 0.052, 0.012));
      a.current.position.lerpVectors(AT.beaker, over, go).lerp(USED, back);
      a.current.position.y += Math.sin(Math.PI * go) * 0.03 + Math.sin(Math.PI * back) * 0.04;
      a.current.rotation.z = -1.15 * go * (1 - back);
    }
    const slide = filtered ? between("filter", 2.75, 3.8) : 0;
    c.current.position.lerpVectors(CATCH, AT.beaker, slide);
    c.current.position.y += Math.sin(Math.PI * slide) * 0.13; // over the dark card
  });
  return (
    <>
      <group ref={a} position={AT.beaker}>
        <Inside which="main" />
        <Beaker mL={0} quality={quality} id="beaker-a" label={weigh ? ["ACID", "HCl"] : undefined} />
      </group>
      <group ref={c} position={CATCH}>
        <Inside which="caught" />
        <Beaker mL={0} quality={quality} id="beaker-c" />
      </group>
    </>
  );
}

// ---------------------------------------------------------------- tools

const steel = <meshStandardMaterial color="#aeb6bd" metalness={0.9} roughness={0.3} />;
const useTex = (lines: LabelLine[], o: LabelOptions) => {
  const tex = useMemo(() => labelTexture(lines, o), []); // eslint-disable-line
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
};

export function Jar() {
  const ref = useRef<THREE.Group>(null),
    scoop = useRef<THREE.Group>(null),
    load = useRef<THREE.Mesh>(null);
  const pick = usePick("powder", ref);
  const S = useScene();
  const tex = useTex([{ text: "?", size: 230, weight: 800, color: "#003260" }], { width: 420, height: 300 });
  useHandle("powder", scoop, SCOOP_PINCH);
  const REST = AT.jar.clone().add(V(0.012, 0.062, 0));
  useFrame(() => {
    const g = scoop.current;
    if (!g) return;
    const k = trip("powder", 0.6, 0.95, 1.5),
      over = S.test === "weigh" ? DISH.clone().add(V(0.004, 0.03, 0)) : AT.beaker.clone().add(V(0.004, BH + 0.02, 0));
    g.position.lerpVectors(REST, over, k);
    g.position.y += Math.sin(Math.PI * k) * 0.06;
    g.rotation.set(k === 1 ? 1.1 : 0, 0, THREE.MathUtils.lerp(1.05, 0.35, k));
    if (load.current) load.current.visible = playing.tool === "powder" && playing.t > 0.1 && playing.t < 0.75;
  });
  const h = 0.082,
    r = 0.031;
  return (
    <>
      <group position={AT.jar} {...pick}>
        <group ref={ref}>
          <mesh position={[0, h * 0.32, 0]}>
            <cylinderGeometry args={[r - 0.002, r - 0.002, h * 0.6, 36]} />
            <meshStandardMaterial color="#fdfdfb" roughness={1} />
          </mesh>
          <mesh position={[0, h / 2, 0]} castShadow renderOrder={1}>
            <cylinderGeometry args={[r, r, h, 40, 1, true]} />
            <meshPhysicalMaterial color="#eef5f8" transparent opacity={0.28} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0, h, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[r, 0.002, 10, 40]} />
            <meshPhysicalMaterial color="#e2ebef" roughness={0.1} clearcoat={1} />
          </mesh>
          <mesh position={[0, h * 0.42, 0]}>
            <cylinderGeometry args={[r + 0.0008, r + 0.0008, h * 0.46, 40, 1, true, -0.8, 1.6]} />
            <meshStandardMaterial map={tex} roughness={0.7} />
          </mesh>
        </group>
        <mesh position={[0, h * 0.6, 0]}>
          <cylinderGeometry args={[r + 0.008, r + 0.008, h * 1.3, 16]} />
          {HIDDEN}
        </mesh>
      </group>
      <group ref={scoop} position={REST}>
        <mesh position={[0.045, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.0018, 0.0022, 0.08, 12]} />
          {steel}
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

/** A stream of liquid falling into the beaker in the middle. */
function Stream({ a, start, end, x, y, color }: { a: ToolId; start: number; end: number; x: number; y: number; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!ref.current) return;
    const on = playing.tool === a && playing.t > start && playing.t < end,
      low = beakerLevelY(Math.max(levels.main, levels.caught));
    ref.current.visible = on;
    ref.current.scale.y = y - low;
    ref.current.position.set(AT.beaker.x + x, AT.beaker.y + (y + low) / 2, AT.beaker.z);
  });
  return (
    <mesh ref={ref} visible={false} raycast={() => {}}>
      <cylinderGeometry args={[0.0016, 0.0013, 1, 10]} />
      <meshPhysicalMaterial color={color} transparent opacity={0.8} roughness={0.05} />
    </mesh>
  );
}

export function Water({ quality }: { quality: Quality }) {
  const ref = useRef<THREE.Group>(null);
  useHandle("water", ref, WASH_BOTTLE_POWER);
  useFrame(() => {
    if (!ref.current) return;
    const k = trip("water", 0.5, 1.7, 2.2);
    // Its nozzle points toward the student; turned to point across, over the rim.
    ref.current.position.lerpVectors(AT.water, AT.beaker.clone().add(V(-0.085, 0.018, 0)), k);
    ref.current.position.y += Math.sin(Math.PI * k) * 0.03;
    ref.current.rotation.set(0, -0.25 + (Math.PI / 2 + 0.25) * k, 0);
    ref.current.rotation.order = "ZYX";
    ref.current.rotation.z = -0.35 * k;
  });
  return (
    <>
      <group ref={ref} position={AT.water} rotation={[0, -0.25, 0]}>
        <WashBottle quality={quality} id="water" />
      </group>
      <Stream a="water" start={0.5} end={1.75} x={0.022} y={0.152} color="#d6ebf7" />
    </>
  );
}

export function Rod() {
  const ref = useRef<THREE.Group>(null),
    pick = usePick("rod", ref);
  useHandle("rod", ref, STICK, V(0, 0.022, 0), UPRIGHT);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const k = trip("rod", 0.4, 2.3, 2.8),
      spin = playing.t * 9;
    // Leaning on the rim toward the student's right hand, so the arm stays off the beaker.
    const inIt = AT.beaker.clone().add(V(0.015 + Math.cos(spin) * 0.006, 0.08, Math.sin(spin) * 0.009));
    g.position.lerpVectors(AT.rod, inIt, k);
    g.position.y += Math.sin(Math.PI * k) * 0.08;
    g.rotation.set(Math.sin(spin) * 0.12 * k, 0, THREE.MathUtils.lerp(-Math.PI / 2, -0.44 + Math.cos(spin) * 0.05, k));
  });
  return (
    <group ref={ref} position={AT.rod} rotation={[0, 0, -Math.PI / 2]} {...pick}>
      <mesh castShadow>
        <capsuleGeometry args={[0.0034, 0.15, 8, 16]} />
        <meshPhysicalMaterial color="#cfe3ee" transparent opacity={0.75} roughness={0.05} clearcoat={1} />
      </mesh>
      <mesh>
        <cylinderGeometry args={[0.013, 0.013, 0.165, 8]} />
        {HIDDEN}
      </mesh>
    </group>
  );
}

export function FilterStand() {
  const ref = useRef<THREE.Group>(null),
    pick = usePick("filter", ref),
    paper = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (paper.current) {
      paper.current.visible = levels.paper > 0.02;
      paper.current.scale.setScalar(0.4 + 0.6 * levels.paper);
    }
  });
  return (
    <group position={AT.stand}>
      <group ref={ref} {...pick}>
        <mesh position={[0, 0.003, -0.02]} castShadow receiveShadow>
          <boxGeometry args={[0.1, 0.006, 0.12]} />
          <meshStandardMaterial color="#46525f" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.095, -0.062]} castShadow>
          <cylinderGeometry args={[0.0038, 0.0038, 0.19, 16]} />
          {steel}
        </mesh>
        <mesh position={[0, FUNNEL_Y + 0.03, -0.035]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.003, 0.003, 0.05, 12]} />
          {steel}
        </mesh>
        <mesh position={[0, FUNNEL_Y + 0.03, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.027, 0.0026, 10, 40]} />
          {steel}
        </mesh>
        <mesh position={[0, FUNNEL_Y + 0.026, 0]}>
          <cylinderGeometry args={[0.036, 0.005, 0.044, 40, 1, true]} />
          <meshPhysicalMaterial color="#e6f0f5" transparent opacity={0.4} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        <mesh position={[0, FUNNEL_Y + 0.0275, 0]}>
          <cylinderGeometry args={[0.034, 0.0045, 0.041, 40, 1, true]} />
          <meshStandardMaterial color="#fbf8ef" roughness={1} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, FUNNEL_Y - 0.008, 0]}>
          <cylinderGeometry args={[0.0042, 0.0034, 0.03, 16, 1, true]} />
          <meshPhysicalMaterial color="#dfeaf0" transparent opacity={0.55} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, FUNNEL_Y + 0.03, 0]}>
          <cylinderGeometry args={[0.045, 0.03, 0.075, 12]} />
          {HIDDEN}
        </mesh>
      </group>
      <mesh ref={paper} position={[0, FUNNEL_Y + 0.028, 0]} visible={false} raycast={() => {}}>
        <sphereGeometry args={[0.024, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#ffffff" roughness={1} />
      </mesh>
    </group>
  );
}

const SQ = ACID_BOTTLE;
/** A squeeze bottle that tips over the beaker and drips. */
export function Squeeze({ id, at, color, lines, stream }: { id: "acid" | "carbonate"; at: THREE.Vector3; color: string; lines: LabelLine[]; stream: string }) {
  const ref = useRef<THREE.Group>(null),
    pick = usePick(id, ref),
    tex = useTex(lines, { width: 560, height: 380 });
  useHandle(id, ref, ACID_POWER);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const k = trip(id, 0.55, 1.6, 2.1),
      lean = 2.25 * k,
      tip = AT.beaker.clone().add(V(0.012, BH + 0.016, 0));
    g.position.lerpVectors(at, tip.add(V(Math.sin(lean) * SQ.tip, -Math.cos(lean) * SQ.tip, 0)), k);
    g.position.y += Math.sin(Math.PI * k) * 0.04;
    g.rotation.z = lean;
  });
  return (
    <>
      <group ref={ref} position={at} {...pick}>
        <mesh position={[0, SQ.h / 2, 0]} castShadow>
          <cylinderGeometry args={[SQ.r, SQ.r, SQ.h, 36]} />
          <meshPhysicalMaterial color="#f3f5f4" roughness={0.45} clearcoat={0.3} />
        </mesh>
        <mesh position={[0, 0.047, 0]}>
          <cylinderGeometry args={[SQ.r + 0.0006, SQ.r + 0.0006, 0.056, 36, 1, true, -1.15, 2.3]} />
          <meshStandardMaterial map={tex} roughness={0.7} />
        </mesh>
        <mesh position={[0, SQ.h + 0.005, 0]} castShadow>
          <cylinderGeometry args={[0.012, 0.015, 0.012, 28]} />
          <meshStandardMaterial color={color} roughness={0.5} />
        </mesh>
        <mesh position={[0, SQ.h + 0.025, 0]} castShadow>
          <cylinderGeometry args={[0.0014, 0.0072, 0.03, 20]} />
          <meshStandardMaterial color={color} roughness={0.5} />
        </mesh>
      </group>
      <Stream a={id} start={0.6} end={1.6} x={0.012} y={BH + 0.014} color={stream} />
    </>
  );
}

/** The bar across the two wires is long enough to rest on the beaker's rim, so the hand can let go. */
const PROBE_REST = AT.tester.clone().add(new THREE.Vector3(0, 0.081, 0.054));
const PROBE_DIP = AT.beaker.clone().add(new THREE.Vector3(0, BH + 0.0035, 0));
export function Tester() {
  const ref = useRef<THREE.Group>(null),
    pick = usePick("tester", ref);
  const probe = useRef<THREE.Group>(null),
    lines = [useRef<Curve>(null), useRef<Curve>(null)];
  const bulb = useRef<THREE.MeshStandardMaterial>(null),
    halo = useRef<THREE.Sprite>(null);
  useHandle("tester", probe, STICK, V(0, 0.034, 0), UPRIGHT);
  const tex = useTex(
    [
      { text: "CONDUCTIVITY", size: 60, weight: 800, color: "#ffffff" },
      { text: "TESTER", size: 60, weight: 800, color: "#ffffff" },
    ],
    { width: 560, height: 200, background: "#0b4a82" },
  );
  const glow = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d")!,
      g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,236,170,.6)");
    g.addColorStop(0.35, "rgba(255,222,130,.22)");
    g.addColorStop(1, "rgba(255,215,120,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  useFrame(() => {
    const k = didShow("tester") ? between("tester", 0, 0.9) : 0,
      p = probe.current;
    if (p) {
      p.position.lerpVectors(PROBE_REST, PROBE_DIP, k);
      p.position.y += Math.sin(Math.PI * k) * 0.09;
      lines.forEach((l, i) => {
        const side = i ? 1 : -1,
          top = p.position.clone().add(V(side * 0.0135, 0.004, 0)),
          port = AT.tester.clone().add(V(side * 0.03, 0.05, 0.01));
        l.current?.setPoints(
          top,
          port,
          top
            .clone()
            .lerp(port, 0.5)
            .add(V(0, 0.05 + 0.02 * k, 0)),
        );
      });
    }
    if (bulb.current) {
      bulb.current.emissiveIntensity = levels.bulb * 1.3;
      bulb.current.color.set("#e9edf0").lerp(new THREE.Color("#fff0c2"), levels.bulb);
    }
    if (halo.current) {
      halo.current.visible = levels.bulb > 0.02;
      halo.current.material.opacity = levels.bulb;
    }
  });
  const base = AT.tester;
  return (
    <>
      <group position={base}>
        <group ref={ref} {...pick}>
          <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.1, 0.05, 0.07]} />
            <meshStandardMaterial color="#0b4a82" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.026, 0.0354]}>
            <planeGeometry args={[0.084, 0.03]} />
            <meshBasicMaterial map={tex} toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.057, -0.005]} castShadow>
            <cylinderGeometry args={[0.012, 0.014, 0.016, 24]} />
            {steel}
          </mesh>
          <mesh position={[0, 0.082, -0.005]}>
            <sphereGeometry args={[0.02, 28, 20]} />
            <meshStandardMaterial ref={bulb} color="#e9edf0" emissive="#ffd672" emissiveIntensity={0} roughness={0.15} />
          </mesh>
          <mesh position={[0, 0.05, 0.02]}>
            <boxGeometry args={[0.12, 0.12, 0.12]} />
            {HIDDEN}
          </mesh>
        </group>
        <sprite ref={halo} position={[0, 0.082, 0.02]} scale={0.125} visible={false} raycast={() => {}}>
          <spriteMaterial map={glow} transparent depthWrite={false} toneMapped={false} />
        </sprite>
      </group>
      {/* Two metal wires, held apart by a bar, with one handle. Its middle is the bar. */}
      <group ref={probe} position={PROBE_REST}>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.013, 0, 0]}>
            <mesh position={[0, -0.04, 0]} castShadow>
              <cylinderGeometry args={[0.0022, 0.0022, 0.076, 12]} />
              <meshStandardMaterial color="#59636d" metalness={0.6} roughness={0.35} />
            </mesh>
            <mesh position={[0, -0.006, 0]}>
              <cylinderGeometry args={[0.004, 0.004, 0.018, 16]} />
              <meshStandardMaterial color={side > 0 ? "#c62828" : "#15181c"} roughness={0.5} />
            </mesh>
          </group>
        ))}
        <mesh castShadow>
          <boxGeometry args={[rInner * 2 + 0.014, 0.007, 0.009]} />
          <meshStandardMaterial color="#e9ecef" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.045, 0]} castShadow>
          <cylinderGeometry args={[0.0026, 0.0026, 0.085, 14]} />
          <meshStandardMaterial color="#e9ecef" roughness={0.6} />
        </mesh>
      </group>
      {[0, 1].map((i) => (
        <QuadraticBezierLine key={i} ref={lines[i]} start={[0, 0, 0]} end={[0, 0.01, 0]} color={i ? "#c62828" : "#15181c"} lineWidth={3} raycast={() => {}} />
      ))}
    </>
  );
}

export function Burner() {
  const ref = useRef<THREE.Group>(null),
    pick = usePick("burner", ref),
    outer = useRef<THREE.Mesh>(null),
    inner = useRef<THREE.Mesh>(null),
    group = useRef<THREE.Group>(null),
    light = useRef<THREE.PointLight>(null);
  const shape = useMemo(
    () =>
      [
        [0, 0],
        [0.0095, 0.002],
        [0.0125, 0.01],
        [0.0138, 0.02],
        [0.0132, 0.032],
        [0.0112, 0.046],
        [0.0084, 0.06],
        [0.005, 0.074],
        [0.002, 0.085],
        [0, 0.09],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  const outerMat = useMemo(() => flameMaterial("#4b8dff", 0.6), []),
    innerMat = useMemo(() => flameMaterial("#a9d3ff", 0.9), []);
  useEffect(
    () => () => {
      outerMat.dispose();
      innerMat.dispose();
    },
    [outerMat, innerMat],
  );
  const blue = useMemo(() => new THREE.Color("#4b8dff"), []),
    yellow = useMemo(() => new THREE.Color("#ffc800"), []),
    innerBlue = useMemo(() => new THREE.Color("#a9d3ff"), []),
    innerYellow = useMemo(() => new THREE.Color("#ffd83a"), []);
  useFrame(({ clock }) => {
    if (!group.current || !outer.current || !inner.current) return;
    const f = levels.flame,
      w = reducedMotion() ? 0 : Math.sin(clock.elapsedTime * 17) * 0.03 + Math.sin(clock.elapsedTime * 29) * 0.02;
    group.current.visible = f > 0.02;
    group.current.scale.set(f * (1 - w), f * (1 + w) * (1 + 0.35 * levels.yellow), f * (1 - w));
    const o = (outer.current.material as THREE.ShaderMaterial).uniforms;
    o.uColor.value.copy(blue).lerp(yellow, levels.yellow);
    // Sodium's yellow is the evidence, so it's nearly solid, and it drowns the blue inside.
    o.uAlpha.value = 0.6 + 2.4 * levels.yellow;
    (inner.current.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(innerBlue).lerp(innerYellow, levels.yellow);
    if (light.current) {
      light.current.color.copy(o.uColor.value);
      // A blue flame lights almost nothing round it.
      light.current.intensity = f * 0.1 * levels.yellow;
    }
  });
  return (
    <group position={AT.burner}>
      <group ref={ref} {...pick}>
        <mesh position={[0, 0.006, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.034, 0.038, 0.012, 40]} />
          <meshStandardMaterial color="#2f3a45" roughness={0.5} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.05, 0]} castShadow>
          <cylinderGeometry args={[0.0085, 0.0085, 0.078, 24]} />
          {steel}
        </mesh>
        <mesh position={[0, 0.026, 0]} castShadow>
          <cylinderGeometry args={[0.013, 0.013, 0.016, 24]} />
          <meshStandardMaterial color="#b98a3a" metalness={0.8} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.07, 0]}>
          <cylinderGeometry args={[0.032, 0.042, 0.17, 12]} />
          {HIDDEN}
        </mesh>
      </group>
      <group ref={group} position={[0, 0.089, 0]} visible={false}>
        <mesh ref={outer} renderOrder={4} raycast={() => {}}>
          <latheGeometry args={[shape, 28]} />
          <primitive object={outerMat} attach="material" />
        </mesh>
        <mesh ref={inner} scale={[0.5, 0.42, 0.5]} renderOrder={5} raycast={() => {}}>
          <latheGeometry args={[shape, 24]} />
          <primitive object={innerMat} attach="material" />
        </mesh>
      </group>
      <pointLight ref={light} position={[0, 0.15, 0.03]} intensity={0} distance={0.6} />
    </group>
  );
}

const LIGHTER_REST = V(0.33, 0.006, 0.09);
/** The lighter: its flame end is its middle, the handle runs along +x. */
export function Lighter() {
  const ref = useRef<THREE.Group>(null),
    spark = useRef<THREE.Mesh>(null);
  useHandle("burner", ref, STICK, V(0.055, 0, 0));
  useFrame(() => {
    if (!ref.current || !spark.current) return;
    const k = trip("burner", 0.6, 1.05, 1.6);
    ref.current.position.lerpVectors(LIGHTER_REST, AT.burner.clone().add(V(0.012, 0.098, 0.004)), k);
    ref.current.position.y += Math.sin(Math.PI * k) * 0.05;
    ref.current.rotation.set(0, -0.2 * (1 - k), 0.15 * k);
    spark.current.visible = playing.tool === "burner" && playing.t > 0.45 && playing.t < 1.05;
  });
  return (
    <group ref={ref} position={LIGHTER_REST}>
      <mesh position={[0.035, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.002, 0.002, 0.07, 12]} />
        {steel}
      </mesh>
      <mesh position={[0.105, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0032, 0.0024, 0.08, 14]} />
        <meshStandardMaterial color="#c62828" roughness={0.5} />
      </mesh>
      <mesh ref={spark} position={[-0.002, 0.004, 0]} visible={false} raycast={() => {}}>
        <sphereGeometry args={[0.004, 12, 10]} />
        <meshBasicMaterial color="#ffc94d" toneMapped={false} />
      </mesh>
    </group>
  );
}

export function Loop() {
  const ref = useRef<THREE.Group>(null),
    pick = usePick("wire", ref);
  useHandle("wire", ref, STICK, V(0.055, 0, 0));
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const used = didShow("wire");
    // The loop's end is the group's origin; the handle runs along +x.
    const dip = used ? between("wire", 0, 0.7) : 0,
      heat = used ? between("wire", 1.1, 1.9) : 0;
    g.position.lerpVectors(AT.wire, AT.beaker.clone().add(V(0.004, 0.026, 0)), dip).lerp(FLAME, heat);
    g.position.y += Math.sin(Math.PI * dip) * 0.12 + Math.sin(Math.PI * heat) * 0.1;
    g.rotation.set(0, THREE.MathUtils.lerp(-0.25, -0.35, heat) * (heat > 0 ? 1 : 1 - dip), 1.35 * dip * (1 - heat) + 0.12 * heat);
  });
  return (
    <group ref={ref} position={AT.wire} {...pick}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.0042, 0.0009, 8, 24]} />
        {steel}
      </mesh>
      <mesh position={[0.036, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.0009, 0.0009, 0.064, 8]} />
        {steel}
      </mesh>
      <mesh position={[0.098, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0042, 0.0042, 0.062, 16]} />
        <meshStandardMaterial color="#7a4a21" roughness={0.7} />
      </mesh>
      <mesh position={[0.06, 0, 0]}>
        <boxGeometry args={[0.14, 0.024, 0.03]} />
        {HIDDEN}
      </mesh>
    </group>
  );
}

export function Dish() {
  const S = useScene(),
    ref = useRef<THREE.Group>(null),
    pick = usePick("dish", ref),
    heap = useRef<THREE.Mesh>(null);
  useHandle("dish", ref, STICK, V(0.012, 0.007, 0));
  const shape = useMemo(
    () =>
      [
        [0, 0],
        [0.012, 0],
        [0.018, 0.009],
        [0.0168, 0.009],
        [0.0112, 0.0018],
        [0, 0.0018],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  useFrame(() => {
    if (heap.current) {
      heap.current.visible = levels.dish > 0.02;
      heap.current.scale.set(0.0125 * levels.dish, 0.009 * levels.dish, 0.0125 * levels.dish);
    }
    if (!ref.current) return;
    const k = trip("dish", 0.4, 0.8, 1.2);
    ref.current.position.lerpVectors(DISH, PAN.clone().add(V(0.004, BH + 0.022, -0.006)), k);
    ref.current.position.y += Math.sin(Math.PI * k) * 0.03;
    ref.current.rotation.x = 1.9 * (playing.tool === "dish" ? ease((playing.t - 0.4) / 0.2) * (1 - ease((playing.t - 0.85) / 0.2)) : 0);
  });
  if (!S.testing || S.test !== "weigh") return null;
  return (
    <group ref={ref} position={DISH} {...pick}>
      <mesh castShadow>
        <latheGeometry args={[shape, 32]} />
        <meshPhysicalMaterial color="#2f5f8f" roughness={0.35} clearcoat={0.6} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.052, 0.007, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0021, 0.0021, 0.074, 12]} />
        <meshPhysicalMaterial color="#2f5f8f" roughness={0.35} clearcoat={0.6} />
      </mesh>
      <mesh ref={heap} position={[0, 0.002, 0]} visible={false}>
        <sphereGeometry args={[1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#ffffff" roughness={1} emissive="#ffffff" emissiveIntensity={0.1} />
      </mesh>
      <mesh position={[0, 0.006, 0]}>
        <cylinderGeometry args={[0.024, 0.022, 0.03, 12]} />
        {HIDDEN}
      </mesh>
    </group>
  );
}
