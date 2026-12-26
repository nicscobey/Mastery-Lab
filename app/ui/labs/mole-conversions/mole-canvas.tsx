"use client";

import { useCallback, useMemo, useRef } from "react";
import * as THREE from "three";
import { balanceText, type Bench } from "@/lib/labs/mole-conversions/model";
import { SUBSTANCES, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { Balance } from "../equipment/balance/model";
import { SafetyGoggles } from "../equipment/goggles/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { LabMonitor, SCREEN_AT, monitorView, type ScreenTable } from "../shell/monitor";
import { usePick } from "../shell/pick";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { ParticleCounter, type CounterShows } from "./counter";
import { BALANCE_AT, COUNTER_AT, GOGGLES_AT, JAR, JAR_SPOTS, PAN } from "./places";
import { Boat, Jars, Pile, Scoop } from "./samples";

// Mole conversions on the shared lab stage (app/ui/labs/shell/stage/stage.tsx):
// the same room, light, camera, Salty and radio as titration. This file
// brings only the jars, the balance and the particle counter, and where the
// camera goes for each view.

export type MoleView = "overview" | "balance" | "counter" | "computer";

const jarTop = (i: number) => JAR_SPOTS[i].clone().setY(JAR.h);
export const SALTY_TARGETS: Record<string, THREE.Vector3> = {
  goggles: GOGGLES_AT.clone().setY(0.03),
  balance: PAN,
  counter: COUNTER_AT,
  computer: SCREEN_AT,
  ...Object.fromEntries((["al", "nacl", "water", "cu", "nahco3", "citric"] as const).map((id, i) => [`jar-${id}`, jarTop(i % 3)])),
};

const OVERVIEW = { pos: new THREE.Vector3(0.05, 0.62, 1.6), target: new THREE.Vector3(0.05, 0.205, -0.04) };
const BALANCE_VIEW = { pos: new THREE.Vector3(BALANCE_AT.x + 0.04, 0.38, 0.62), target: new THREE.Vector3(BALANCE_AT.x + 0.04, 0.09, 0.07) };
const COUNTER_VIEW = { pos: new THREE.Vector3(COUNTER_AT.x + 0.1, 0.33, 0.86), target: new THREE.Vector3(COUNTER_AT.x + 0.1, 0.26, -0.15) };
const FOCUS_RANGE: Record<MoleView, number> = { overview: 3.5, balance: 1, counter: 1.6, computer: 0.6 };
export const ORBIT_LIMITS: Record<MoleView, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  balance: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.7, zoomMax: 1.4 },
  counter: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.6, zoomMax: 1.4 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function MoleCanvas(props: {
  bench: Bench;
  view: MoleView;
  jars: readonly SubstanceId[];
  counter: CounterShows;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  radio: { channel: string; on: boolean };
  /** What to click next (guided): a jar, the goggles or the Tare key. */
  mark: SubstanceId | "goggles" | "tare" | null;
  table: ScreenTable;
  /** The computer's page, when the student is looking at it. */
  screen: React.ReactNode;
}) {
  const { view, mark, bench, jars } = props;
  const goal = useCallback((): CameraGoal => {
    const v = { overview: OVERVIEW, balance: BALANCE_VIEW, counter: COUNTER_VIEW, computer: null }[view] ?? monitorView();
    // A narrow screen (a phone) steps back, so the whole bench stays in view.
    const narrow = typeof window === "undefined" || view === "computer" ? 1 : Math.max(1, 0.95 / (window.innerWidth / window.innerHeight));
    const pos = v.pos.clone().sub(v.target).multiplyScalar(Math.min(narrow, 1.75)).add(v.target);
    return { pos, target: v.target.clone(), focusRange: FOCUS_RANGE[view] };
  }, [view]);
  const text = balanceText(bench);
  const reading = useMemo(() => () => ({ text, steady: true }), [text]);
  const markJar = mark && mark !== "goggles" && mark !== "tare" ? jars.indexOf(mark) : -1;
  const boat = bench.boat;
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      <ParticleCounter shows={props.counter} />
      <group position={BALANCE_AT}>
        <Balance x={0} z={0} reading={reading} boat={null} tareNext={mark === "tare"} />
      </group>
      <Boat>{boat && <Pile of={SUBSTANCES[boat.of]} grams={boat.grams} />}</Boat>
      <Jars jars={jars} quality={props.quality} />
      <Scoop bench={bench} jars={jars} />
      {!bench.goggles && <Goggles />}
      <LabMonitor live={view === "computer"} table={props.table}>
        {props.screen}
      </LabMonitor>
      <RadioProp {...props.radio} />
      {markJar >= 0 && <PointerArrow at={jarTop(markJar).setY(JAR.h + 0.02)} size={1.4} />}
      {markJar >= 0 && <PulseRing at={JAR_SPOTS[markJar].clone().setY(0.0015)} radius={JAR.r + 0.008} />}
      {mark === "goggles" && <PointerArrow at={GOGGLES_AT.clone().setY(0.08)} size={1.6} />}
      {mark === "goggles" && <PulseRing at={GOGGLES_AT.clone().setY(0.0015)} radius={0.09} />}
    </LabStage>
  );
}

function Goggles() {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("goggles", ref);
  return (
    <group ref={ref} {...pick}>
      <SafetyGoggles x={GOGGLES_AT.x} z={GOGGLES_AT.z} yaw={Math.PI - 0.5} />
      <mesh position={[GOGGLES_AT.x, 0.03, GOGGLES_AT.z]}>
        <boxGeometry args={[0.2, 0.07, 0.14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
