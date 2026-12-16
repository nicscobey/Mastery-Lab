"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { INDICATORS, type IndicatorId } from "@/lib/labs/titration/indicators";
import { RadioProp } from "../shell/radio/radio-prop";
import { BOTTLE_ORDER, BOTTLE_SPACING, INDICATOR_RACK, indicatorBottleAt } from "./bench-layout";
import { DROPPER_SEAT, GOGGLES_PICK, GOGGLES_YAW, carrying, shownAction, type HandAction } from "./hand-actions";
import { usePick } from "../shell/pick";
import { PointerArrow } from "./setup-props";
import { labelTexture } from "../shell/stage/textures";
import { SafetyGoggles } from "../equipment/goggles/model";
import { Dropper } from "../equipment/dropper/model";

// Things on the bench the student picks up by clicking: the safety goggles,
// three indicator dropper bottles in a small rack beside the stand, and a
// radio (radio-prop.tsx). A pulsing ring on the bench marks the one the
// current task is about.

export const GOGGLES_AT = GOGGLES_PICK;
// The dropper bottles' places are in bench-layout.ts (the hand's path and its tests use them too).
export { BOTTLE_ORDER, INDICATOR_RACK, indicatorBottleAt } from "./bench-layout";

export type BenchPropsProps = {
  /** The goggles are still on the bench (not yet put on). */
  gogglesOnBench: boolean;
  /** Which item to mark with a pulsing ring, if any. */
  mark: "goggles" | "indicator" | null;
  /** The radio: the channel it's on. */
  radio: { channel: string; on: boolean };
};

// Clicking them: see pick.tsx (ids "goggles", "indicator-<id>", "radio").
export function BenchProps({ gogglesOnBench, mark, radio, action }: BenchPropsProps & { action: HandAction | null }) {
  // While the hand carries the goggles or a dropper, it's not on the bench.
  const goggles = useRef<THREE.Group>(null);
  const droppers = useRef<Partial<Record<IndicatorId, THREE.Group | null>>>({});
  const pickGoggles = usePick("goggles", goggles);
  useFrame(() => {
    const shown = shownAction(action);
    if (goggles.current) goggles.current.visible = !carrying(shown, "goggles");
    for (const id of BOTTLE_ORDER) {
      const top = droppers.current[id];
      if (top) top.visible = !(shown?.indicator === id && carrying(shown, "indicator"));
    }
  });
  return (
    <group>
      {gogglesOnBench && (
        <group
          ref={goggles}
          {...pickGoggles}
        >
          <SafetyGoggles x={GOGGLES_AT.x} z={GOGGLES_AT.z} yaw={GOGGLES_YAW} />
          {/* A generous, invisible hit area. */}
          <mesh position={[GOGGLES_AT.x, 0.03, GOGGLES_AT.z]}>
            <boxGeometry args={[0.2, 0.07, 0.14]} />
            <meshBasicMaterial visible={false} />
          </mesh>
        </group>
      )}
      <IndicatorRack tops={droppers} />
      <RadioProp {...radio} />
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

// ---------------------------------------------------------------- indicators

function IndicatorRack({
  tops,
}: {
  /** Each bottle's dropper (collar and bulb), hidden while the hand has it. */
  tops: React.RefObject<Partial<Record<IndicatorId, THREE.Group | null>>>;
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
        <DropperBottle key={id} id={id} top={(g) => void (tops.current[id] = g)} />
      ))}
    </group>
  );
}

const BAND: Record<IndicatorId, string> = { phenolphthalein: "#d63384", bromothymol_blue: "#2f6fd0", methyl_orange: "#e8742a" };

function DropperBottle({ id, top }: { top: (g: THREE.Group | null) => void; id: IndicatorId }) {
  const at = indicatorBottleAt(id);
  const root = useRef<THREE.Group>(null);
  const pick = usePick(`indicator-${id}`, root);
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
      label.dispose();
    },
    [glass, label],
  );
  return (
    <group ref={root} position={[at.x, 0.004, at.z]} {...pick}>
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
      {/* The dropper (the same model the hand takes out), seated: its tip 2 mm above the bottle's base (DROPPER_SEAT). */}
      <group ref={top} position={[0, DROPPER_SEAT.y - 0.004, 0]}>
        <Dropper castShadow />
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
