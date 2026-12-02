"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { INDICATORS, type IndicatorId } from "@/lib/labs/titration/indicators";
import { labelTexture } from "./textures";

// Things on the bench the student picks up by clicking: the safety goggles,
// and three indicator dropper bottles in a small rack beside the stand. A
// pulsing ring on the bench marks the one the current task is about.

export const GOGGLES_AT = new THREE.Vector3(-0.43, 0, 0.05);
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
};

export function BenchProps({ gogglesOnBench, onGoggles, onIndicator, onHover, mark }: BenchPropsProps) {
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
          onClick={(e) => {
            e.stopPropagation();
            leave();
            onGoggles();
          }}
          onPointerOver={hover("Safety goggles: click to put them on")}
          onPointerOut={leave}
        >
          <SafetyGoggles x={GOGGLES_AT.x} z={GOGGLES_AT.z} />
          {/* A generous, invisible hit area. */}
          <mesh position={[GOGGLES_AT.x, 0.03, GOGGLES_AT.z]}>
            <boxGeometry args={[0.2, 0.07, 0.14]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </group>
      )}
      <IndicatorRack onPick={onIndicator} hover={hover} leave={leave} />
      {mark === "goggles" && gogglesOnBench && <TaskRing x={GOGGLES_AT.x} z={GOGGLES_AT.z} radius={0.1} />}
      {mark === "indicator" && <TaskRing x={indicatorBottleAt("phenolphthalein").x} z={INDICATOR_RACK.z} radius={0.032} />}
    </group>
  );
}

/** Safety goggles lying on the bench: clear wrap-around lens, blue frame and strap. */
export function SafetyGoggles({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.028, z]} rotation={[0, 0.5, 0]}>
      <mesh scale={[1, 0.55, 0.6]} castShadow>
        <torusGeometry args={[0.08, 0.004, 8, 48, Math.PI]} />
        <meshStandardMaterial color="#1f4fa8" roughness={0.5} />
      </mesh>
      <mesh scale={[1, 0.55, 0.6]}>
        <sphereGeometry args={[0.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial color="#eef6fb" transparent opacity={0.25} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.022, -0.02]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.075, 0.006, 6, 48, Math.PI]} />
        <meshStandardMaterial color="#1b2430" roughness={0.8} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- indicators

function IndicatorRack({
  onPick,
  hover,
  leave,
}: {
  onPick: (id: IndicatorId) => void;
  hover: (label: string) => (e: ThreeEvent<PointerEvent>) => void;
  leave: () => void;
}) {
  const plastic = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#f2f3f1", roughness: 0.42, clearcoat: 0.2 }), []);
  useEffect(() => () => plastic.dispose(), [plastic]);
  const w = BOTTLE_SPACING * 3 + 0.012;
  return (
    <group>
      {/* A low white rack with a hole for each bottle. */}
      <group position={[INDICATOR_RACK.x, 0, INDICATOR_RACK.z]}>
        <mesh position={[0, 0.003, 0]} material={plastic} castShadow receiveShadow>
          <boxGeometry args={[w, 0.006, 0.05]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0.012, s * 0.022]} material={plastic} castShadow receiveShadow>
            <boxGeometry args={[w, 0.024, 0.006]} />
          </mesh>
        ))}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[(s * w) / 2, 0.012, 0]} material={plastic} castShadow>
            <boxGeometry args={[0.006, 0.024, 0.05]} />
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
}: {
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
      <mesh position={[0, 0.022, 0]} rotation={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.0139, 0.0139, 0.026, 40, 1, true, -1.1, 2.2]} />
        <meshStandardMaterial map={label} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.0375, 0]}>
        <cylinderGeometry args={[0.0139, 0.0139, 0.004, 40, 1, true]} />
        <meshStandardMaterial color={BAND[id]} roughness={0.6} />
      </mesh>
      {/* Screw collar and rubber bulb. */}
      <mesh position={[0, 0.062, 0]} castShadow>
        <cylinderGeometry args={[0.0078, 0.0078, 0.01, 24]} />
        <meshStandardMaterial color="#1c1d20" roughness={0.5} />
      </mesh>
      <mesh geometry={bulb} position={[0, 0.067, 0]} castShadow>
        <meshPhysicalMaterial color="#232325" roughness={0.55} sheen={0.4} />
      </mesh>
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
