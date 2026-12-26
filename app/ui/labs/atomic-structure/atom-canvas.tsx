"use client";

import { useCallback } from "react";
import * as THREE from "three";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { LabMonitor, SCREEN_AT, monitorView, type ScreenTable } from "../shell/monitor";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { AtomBuilder, type Off } from "./builder";
import { ATOM_AT, BUILDER, DISHES, DISH_R } from "./places";

// Atomic structure on the shared lab stage (app/ui/labs/shell/stage/stage.tsx):
// the same room, light, camera, Salty and radio as titration. This file
// brings only the atom builder, and where the camera goes for each view.

export type AtomView = "overview" | "builder" | "computer";

export const SALTY_TARGETS: Record<string, THREE.Vector3> = {
  builder: ATOM_AT,
  protons: DISHES.p.clone().setY(0.03),
  neutrons: DISHES.n.clone().setY(0.03),
  electrons: DISHES.e.clone().setY(0.03),
  computer: SCREEN_AT,
};

const OVERVIEW = { pos: new THREE.Vector3(0.03, 0.62, 1.62), target: new THREE.Vector3(0.03, 0.215, -0.06) };
const CLOSE = { pos: new THREE.Vector3(BUILDER.x + 0.05, 0.42, 1.02), target: new THREE.Vector3(BUILDER.x + 0.05, 0.235, -0.06) };
const FOCUS_RANGE: Record<AtomView, number> = { overview: 3.5, builder: 1.6, computer: 0.6 };
export const ORBIT_LIMITS: Record<AtomView, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  builder: { yaw: 0.7, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.6, zoomMax: 1.4 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function AtomCanvas(props: {
  bench: Bench;
  view: AtomView;
  cloud: boolean;
  gold: boolean;
  off: Off;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  radio: { channel: string; on: boolean };
  /** The dish to click next (guided). */
  mark: "p" | "n" | "e" | null;
  table: ScreenTable;
  /** The computer's page, when the student is looking at it. */
  screen: React.ReactNode;
}) {
  const { view, mark } = props;
  const goal = useCallback((): CameraGoal => {
    const v = view === "computer" ? monitorView() : view === "builder" ? CLOSE : OVERVIEW;
    // A narrow screen (a phone) steps back, so the whole builder stays in view.
    const narrow = typeof window === "undefined" || view === "computer" ? 1 : Math.max(1, 0.95 / (window.innerWidth / window.innerHeight));
    const pos = v.pos.clone().sub(v.target).multiplyScalar(Math.min(narrow, 1.75)).add(v.target);
    return { pos, target: v.target.clone(), focusRange: FOCUS_RANGE[view] };
  }, [view]);
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      <AtomBuilder bench={props.bench} cloud={props.cloud} gold={props.gold} off={props.off} />
      <LabMonitor live={view === "computer"} table={props.table}>
        {props.screen}
      </LabMonitor>
      <RadioProp {...props.radio} />
      {mark && <PointerArrow at={DISHES[mark].clone().setY(0.055)} size={1} />}
      {mark && <PulseRing at={DISHES[mark].clone().setY(0.0015)} radius={DISH_R + 0.008} />}
    </LabStage>
  );
}
