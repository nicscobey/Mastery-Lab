"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { INDICATORS, type IndicatorId } from "@/lib/labs/titration/indicators";
import { RadioProp } from "./radio-prop";
import { GOGGLES_PICK, GOGGLES_YAW, carrying, type HandAction } from "./hand-actions";
import { PointerArrow } from "./setup-props";
import { labelTexture } from "./textures";

// Things on the bench the student picks up by clicking: the safety goggles,
// three indicator dropper bottles in a small rack beside the stand, and a
// radio (radio-prop.tsx). A pulsing ring on the bench marks the one the
// current task is about.

export const GOGGLES_AT = GOGGLES_PICK;
export const INDICATOR_RACK = new THREE.Vector3(0.17, 0, 0.2);
const BOTTLE_ORDER: IndicatorId[] = ["phenolphthalein", "bromothymol_blue", "methyl_orange"];
const BOTTLE_SPACING = 0.042;
/** Where each dropper bottle stands. */
export const indicatorBottleAt = (id: IndicatorId) =>
  new THREE.Vector3(INDICATOR_RACK.x + (BOTTLE_ORDER.indexOf(id) - 1) * BOTTLE_SPACING, 0, INDICATOR_RACK.z);

export type BenchPropsProps = {
  /** The goggles are still on the bench (not yet put on). */
  gogglesOnBench: boolean;
  onGoggles: () => void;
  onIndicator: (id: IndicatorId) => void;
  /** Hover text for the pointer (null when it leaves). */
  onHover: (label: string | null) => void;
  /** Which item to mark with a pulsing ring, if any. */
  mark: "goggles" | "indicator" | null;
  /** The radio: the channel it's on, and tuning to the next. */
  radio: { channel: string; on: boolean; onNext: () => void };
};

export function BenchProps({ gogglesOnBench, onGoggles, onIndicator, onHover, mark, radio, action }: BenchPropsProps & { action: HandAction | null }) {
  // While the hand carries the goggles or a dropper, it's not on the bench.
  const goggles = useRef<THREE.Group>(null);
  const droppers = useRef<Partial<Record<IndicatorId, THREE.Group | null>>>({});
  useFrame(() => {
    if (goggles.current) goggles.current.visible = !carrying(action, "goggles");
    for (const id of BOTTLE_ORDER) {
      const top = droppers.current[id];
      if (top) top.visible = !(action?.indicator === id && carrying(action, "indicator"));
    }
  });
  const hover = (label: string) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = "pointer";
    onHover(label);
  };
  const leave = () => {
    document.body.style.cursor = "";
    onHover(null);
  };
  useEffect(() => () => void (document.body.style.cursor = ""), []);
  return (
    <group>
      {gogglesOnBench && (
        <group
          ref={goggles}
          onClick={(e) => {
            e.stopPropagation();
            leave();
            onGoggles();
          }}
          onPointerOver={hover("Safety goggles: click to put them on")}
          onPointerOut={leave}
        >
          <SafetyGoggles x={GOGGLES_AT.x} z={GOGGLES_AT.z} yaw={GOGGLES_YAW} />
          {/* A generous, invisible hit area. */}
          <mesh position={[GOGGLES_AT.x, 0.03, GOGGLES_AT.z]}>
            <boxGeometry args={[0.2, 0.07, 0.14]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </group>
      )}
      <IndicatorRack onPick={onIndicator} hover={hover} leave={leave} tops={droppers} />
      <RadioProp {...radio} hover={hover} leave={leave} />
      {mark === "goggles" && gogglesOnBench && (
        <>
          <TaskRing x={GOGGLES_AT.x} z={GOGGLES_AT.z} radius={0.1} />
          <PointerArrow at={GOGGLES_AT.clone().setY(0.08)} size={2.6} />
        </>
      )}
      {mark === "indicator" && (
        <>
          <TaskRing x={indicatorBottleAt("phenolphthalein").x} z={INDICATOR_RACK.z} radius={0.032} />
          <PointerArrow at={indicatorBottleAt("phenolphthalein").setY(0.098)} />
        </>
      )}
    </group>
  );
}

/** Pacifica navy and green (the brand colors). */
const NAVY = "#003260";
const GREEN = "#009041";

/**
 * A bar with a rectangular cross-section along a path: at each point it
 * spans `side` (±w/2, across the path, level) and `up` (0 … h).
 */
export function bar(points: THREE.Vector3[], w: number, h: number) {
  const positions: number[] = [];
  const index: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  points.forEach((p, i) => {
    const t = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
    const side = new THREE.Vector3().crossVectors(t, up).normalize().multiplyScalar(w / 2);
    // Corners: bottom-out, top-out, top-in, bottom-in.
    for (const [sx, sy] of [[1, 0], [1, 1], [-1, 1], [-1, 0]]) {
      const c = p.clone().addScaledVector(side, sx).addScaledVector(up, sy * h);
      positions.push(c.x, c.y, c.z);
    }
  });
  for (let i = 0; i < points.length - 1; i += 1) {
    for (let k = 0; k < 4; k += 1) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      index.push(a, a + 4, b, b, a + 4, b + 4);
    }
  }
  // End caps.
  const last = (points.length - 1) * 4;
  index.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  // Shared corners: smooth shading, like molded plastic (faceted, it bands along the curve).
  g.computeVertexNormals();
  return g;
}

/**
 * Safety glasses resting on the bench, as they'd be set down: a clear
 * wrap-around lens (one piece, notched for the nose) under a navy brow bar,
 * the temple arms open behind, each with a green ratchet section by the
 * hinge and a green tip. They rest on the lens's lower edge and the arm tips.
 * Local space: lens front toward +z, bench at y = 0.
 */
function glassesGeometry() {
  const R = 0.085; // curvature of the wrap
  const A = 0.95; // half the wrap angle
  const H = 0.045; // lens height
  const at = (a: number, y: number, r = R) => new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r - R);
  // Lens outline: straight top under the brow bar; the bottom rises at the nose and rounds up at the outer corners.
  const bottom = (a: number) => 0.019 * Math.exp(-((a / 0.2) ** 2)) + 0.016 * THREE.MathUtils.smoothstep(Math.abs(a), 0.62, A) ** 1.5;
  const nA = 72;
  const nV = 8;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= nA; i += 1) {
    const a = -A + (2 * A * i) / nA;
    for (let k = 0; k <= nV; k += 1) {
      const y = THREE.MathUtils.lerp(bottom(a), H, k / nV);
      // Molded: bowed out a little at mid-height.
      const p = at(a, y, R + 0.003 * Math.sin((k / nV) * Math.PI));
      positions.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < nA; i += 1) {
    for (let k = 0; k < nV; k += 1) {
      const p = i * (nV + 1) + k;
      const q = p + nV + 1;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const lens = new THREE.BufferGeometry();
  lens.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  lens.setIndex(index);
  lens.computeVertexNormals();

  // Brow bar along the top of the lens, a little past its ends.
  const brow = bar(
    Array.from({ length: 49 }, (_, i) => at(-A - 0.04 + ((2 * A + 0.08) * i) / 48, H - 0.004, R + 0.0015)),
    0.007,
    0.011,
  );

  // Temples: from the hinges straight back (spreading a little for the head), sloping down to the bench, tips bent down.
  const temple = (s: number) => {
    const hinge = at(s * (A + 0.04), H - 0.003, R + 0.0015);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      const back = 0.14 * t;
      const drop = THREE.MathUtils.lerp(0, H - 0.012, t) + 0.01 * THREE.MathUtils.smoothstep(t, 0.82, 1);
      pts.push(new THREE.Vector3(hinge.x + s * 0.016 * t, hinge.y - drop - 0.005, hinge.z - back));
    }
    return pts;
  };
  const temples = [-1, 1].map((s) => {
    const pts = temple(s);
    return { arm: bar(pts, 0.0042, 0.008), ratchet: bar(pts.slice(2, 8), 0.0052, 0.0095), tip: bar(pts.slice(16), 0.005, 0.0088) };
  });
  // Hinge blocks joining the brow bar to the temples.
  const hinges = [-1, 1].map((s) => bar([at(s * (A - 0.02), H - 0.006, R + 0.002), at(s * (A + 0.07), H - 0.006, R + 0.002).add(new THREE.Vector3(0, 0, -0.008))], 0.009, 0.012));
  return { lens, brow, temples, hinges };
}

/** Safety goggles, lens center at (x, z) on the bench, turned `yaw` about the vertical (0: lens front toward +z). */
export function SafetyGoggles({ x, z, yaw = 0 }: { x: number; z: number; yaw?: number }) {
  const g = useMemo(() => glassesGeometry(), []);
  const mats = useMemo(
    () => ({
      navy: new THREE.MeshPhysicalMaterial({ color: NAVY, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
      green: new THREE.MeshPhysicalMaterial({ color: GREEN, roughness: 0.4, clearcoat: 0.5 }),
      lens: new THREE.MeshPhysicalMaterial({
        color: "#eef6fb",
        transparent: true,
        opacity: 0.2,
        roughness: 0.04,
        clearcoat: 1,
        envMapIntensity: 1.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      [g.lens, g.brow, ...g.hinges, ...g.temples.flatMap((t) => [t.arm, t.ratchet, t.tip])].forEach((x) => x.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [g, mats],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh geometry={g.lens} material={mats.lens} renderOrder={2} />
      <mesh geometry={g.brow} material={mats.navy} castShadow />
      {g.hinges.map((h, i) => (
        <mesh key={i} geometry={h} material={mats.navy} castShadow />
      ))}
      {g.temples.map((t, i) => (
        <group key={i}>
          <mesh geometry={t.arm} material={mats.navy} castShadow />
          <mesh geometry={t.ratchet} material={mats.green} />
          <mesh geometry={t.tip} material={mats.green} castShadow />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- indicators

function IndicatorRack({
  onPick,
  hover,
  leave,
  tops,
}: {
  /** Each bottle's dropper (collar and bulb), hidden while the hand has it. */
  tops: React.RefObject<Partial<Record<IndicatorId, THREE.Group | null>>>;
  onPick: (id: IndicatorId) => void;
  hover: (label: string) => (e: ThreeEvent<PointerEvent>) => void;
  leave: () => void;
}) {
  const plastic = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#f2f3f1", roughness: 0.42, clearcoat: 0.2 }), []);
  useEffect(() => () => plastic.dispose(), [plastic]);
  const w = BOTTLE_SPACING * 3 + 0.012;
  return (
    <group>
      {/* A low white rack with a hole for each bottle (low, so it doesn't hide the labels). */}
      <group position={[INDICATOR_RACK.x, 0, INDICATOR_RACK.z]}>
        <mesh position={[0, 0.003, 0]} material={plastic} castShadow receiveShadow>
          <boxGeometry args={[w, 0.006, 0.05]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0.005, s * 0.022]} material={plastic} castShadow receiveShadow>
            <boxGeometry args={[w, 0.01, 0.006]} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[(s * w) / 2, 0.005, 0]} material={plastic} castShadow>
            <boxGeometry args={[0.006, 0.01, 0.05]} />
          </mesh>
        ))}
      </group>
      {BOTTLE_ORDER.map((id) => (
        <DropperBottle
          key={id}
          id={id}
          onClick={(e) => {
            e.stopPropagation();
            onPick(id);
          }}
          onOver={hover(`${INDICATORS[id].name}: click to add 2 drops`)}
          onOut={leave}
          top={(g) => void (tops.current[id] = g)}
        />
      ))}
    </group>
  );
}

const BAND: Record<IndicatorId, string> = { phenolphthalein: "#d63384", bromothymol_blue: "#2f6fd0", methyl_orange: "#e8742a" };

function DropperBottle({
  id,
  onClick,
  onOver,
  onOut,
  top,
}: {
  top: (g: THREE.Group | null) => void;
  id: IndicatorId;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onOver: (e: ThreeEvent<PointerEvent>) => void;
  onOut: () => void;
}) {
  const at = indicatorBottleAt(id);
  const glass = useMemo(() => {
    const pts = [
      [0, 0],
      [0.0128, 0],
      [0.0136, 0.002],
      [0.0136, 0.044],
      [0.012, 0.05],
      [0.0068, 0.054],
      [0.0062, 0.058],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pts, 40);
  }, []);
  const bulb = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i += 1) {
      const a = (i / 16) * Math.PI;
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.sin(a) * 0.0062), 0.009 - Math.cos(a) * 0.012));
    }
    return new THREE.LatheGeometry(pts, 24);
  }, []);
  const label = useMemo(() => {
    const [first, ...rest] = INDICATORS[id].name.split(" ");
    const tex = labelTexture(
      [
        { text: first.toUpperCase(), size: rest.length ? 58 : 46, weight: 800, color: "#1a2433" },
        { text: rest.join(" ").toUpperCase() || "INDICATOR", size: 46, weight: 700, color: "#1a2433" },
      ],
      { width: 512, height: 220, background: "#fbfaf6" },
    );
    return tex;
  }, [id]);
  useEffect(
    () => () => {
      glass.dispose();
      bulb.dispose();
      label.dispose();
    },
    [glass, bulb, label],
  );
  return (
    <group position={[at.x, 0.004, at.z]} onClick={onClick} onPointerOver={onOver} onPointerOut={onOut}>
      <mesh geometry={glass} castShadow>
        <meshPhysicalMaterial color="#6b3510" roughness={0.12} clearcoat={1} transparent opacity={0.88} />
      </mesh>
      {/* Label with a color band for the indicator. */}
      {/* Turned toward the close-up of the bottles, where the labels are read. */}
      <mesh position={[0, 0.0245, 0]} rotation={[0, 0.12, 0]}>
        <cylinderGeometry args={[0.0139, 0.0139, 0.026, 40, 1, true, -1.1, 2.2]} />
        <meshStandardMaterial map={label} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.0395, 0]}>
        <cylinderGeometry args={[0.0139, 0.0139, 0.004, 40, 1, true]} />
        <meshStandardMaterial color={BAND[id]} roughness={0.6} />
      </mesh>
      {/* Screw collar and rubber bulb (the dropper, which the hand takes out). */}
      <group ref={top}>
      <mesh position={[0, 0.062, 0]} castShadow>
        <cylinderGeometry args={[0.0078, 0.0078, 0.01, 24]} />
        <meshStandardMaterial color="#1c1d20" roughness={0.5} />
      </mesh>
      <mesh geometry={bulb} position={[0, 0.067, 0]} castShadow>
        <meshPhysicalMaterial color="#232325" roughness={0.55} sheen={0.4} />
      </mesh>
      </group>
      <mesh position={[0, 0.045, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 0.1, 12]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- task marker

function TaskRing({ x, z, radius }: { x: number; z: number; radius: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <mesh position={[x, 0.0015, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
      <ringGeometry args={[radius, radius + 0.006, 64]} />
      <meshBasicMaterial ref={mat} color="#ffb020" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
