"use client";

import { useCallback } from "react";
import * as THREE from "three";
import type { El } from "@/lib/labs/molecules/chem";
import type { Bench } from "@/lib/labs/molecules/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { LabMonitor, SCREEN_AT, monitorView, type ScreenTable } from "../shell/monitor";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { ATOM_DISH, MoleculeBench, PAIR_DISH, type Off } from "./bench";
import { DISH_R, FRONT_Z, MODEL_AT, SWITCH_AT, VIEWER, dishX } from "./places";
import type { Turned } from "./models";

// The molecule lab on the shared lab stage (app/ui/labs/shell/stage/stage.tsx):
// the same room, light, camera, Salty and radio as titration. This file
// brings only the molecule bench, and where the camera goes for each view.

export type MoleculeView = "overview" | "viewer" | "computer";

/** Where the things Salty points at are. An atom's dish moves with how many there are. */
export function targetsFor(dishes: readonly El[]): Record<string, THREE.Vector3> {
  const at = (x: number) => new THREE.Vector3(x, 0.03, FRONT_Z);
  return {
    viewer: MODEL_AT,
    [ATOM_DISH]: at(dishX(0, 2)),
    [PAIR_DISH]: at(dishX(1, 2)),
    switch: SWITCH_AT.clone().setY(0.04),
    computer: SCREEN_AT,
    ...Object.fromEntries(dishes.map((el, i) => [el, at(dishX(i, dishes.length))])),
  };
}

const OVERVIEW = { pos: new THREE.Vector3(0.05, 0.6, 1.62), target: new THREE.Vector3(0.05, 0.19, -0.06) };
const CLOSE = { pos: new THREE.Vector3(VIEWER.x + 0.07, 0.37, 1.08), target: new THREE.Vector3(VIEWER.x + 0.07, 0.205, -0.06) };
const FOCUS_RANGE: Record<MoleculeView, number> = { overview: 3.5, viewer: 1.6, computer: 0.6 };
export const ORBIT_LIMITS: Record<MoleculeView, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  viewer: { yaw: 0.7, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.6, zoomMax: 1.4 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function MoleculeCanvas(props: {
  bench: Bench;
  view: MoleculeView;
  off: Off;
  dishes: readonly El[];
  turned: React.RefObject<Turned>;
  temp: number | null;
  signs: boolean;
  drawing: boolean;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  targets: Record<string, THREE.Vector3>;
  radio: { channel: string; on: boolean };
  /** The dish or switch to use next (guided). */
  mark: string | null;
  table: ScreenTable;
  /** The computer's page, when the student is looking at it. */
  screen: React.ReactNode;
}) {
  const { view, mark, targets } = props;
  const goal = useCallback((): CameraGoal => {
    const v = view === "computer" ? monitorView() : view === "viewer" ? CLOSE : OVERVIEW;
    // A narrow screen (a phone) steps back, so the whole viewer stays in view.
    const narrow = typeof window === "undefined" || view === "computer" ? 1 : Math.max(1, 1.1 / (window.innerWidth / window.innerHeight));
    const target = v.target.clone();
    if (narrow > 1.3) target.x = VIEWER.x;
    const pos = v.pos.clone().sub(v.target).multiplyScalar(Math.min(narrow, 2)).add(target);
    return { pos, target, focusRange: FOCUS_RANGE[view] };
  }, [view]);
  const at = mark ? targets[mark] : null;
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      <MoleculeBench bench={props.bench} off={props.off} dishes={props.dishes} turned={props.turned} orbit={props.orbit} temp={props.temp} signs={props.signs} drawing={props.drawing} />
      <LabMonitor live={view === "computer"} table={props.table}>
        {props.screen}
      </LabMonitor>
      <RadioProp {...props.radio} />
      {at && <PointerArrow at={at.clone().setY(mark === "switch" ? 0.085 : 0.066)} size={1} />}
      {at && <PulseRing at={at.clone().setY(0.0015)} radius={DISH_R + (mark === "switch" ? 0.018 : 0.008)} />}
    </LabStage>
  );
}
