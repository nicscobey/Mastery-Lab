"use client";

import { useCallback, useMemo } from "react";
import * as THREE from "three";
import { balanceShows, variantOf, type Bench } from "@/lib/labs/stoichiometry/model";
import { Balance } from "../equipment/balance/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { LabMonitor, SCREEN_AT, monitorView, type ScreenTable } from "../shell/monitor";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { ScreenAnchor } from "../shell/stage/anchor";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { ACID_BOTTLE, BALANCE_RIGHT, DISH, DISH_SPOTS, HOT_PLATE, SPOTS, type Mark } from "./bench-layout";
import { AcidBottle, CoolingMat, EvaporatingDish, Goggles, HotPlate, PowderJar } from "./bench-props";

// Stoichiometry on the shared lab stage: the same room, light, camera, Salty
// and radio as titration. This file brings its equipment, and says where the
// camera goes for each view.

export type StoichView = "overview" | "balance" | "hotplate" | "computer";

const OVERVIEW = { pos: new THREE.Vector3(0.02, 0.62, 1.62), target: new THREE.Vector3(0.02, 0.22, -0.06) };
const VIEWS: Record<Exclude<StoichView, "computer">, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  overview: OVERVIEW,
  // The display, the pan, and the jar beside them.
  balance: { pos: new THREE.Vector3(-0.2, 0.42, 0.56), target: new THREE.Vector3(-0.19, 0.045, -0.05) },
  // Down into the dish on the plate; to its right, room for the card.
  hotplate: { pos: new THREE.Vector3(0.15, 0.44, 0.5), target: new THREE.Vector3(0.15, 0.06, -0.08) },
};
const FOCUS_RANGE: Record<StoichView, number> = { overview: 3.5, balance: 0.9, hotplate: 0.9, computer: 0.6 };
export const ORBIT_LIMITS: Record<StoichView, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  balance: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.7, zoomMax: 1.4 },
  hotplate: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.6, zoomMax: 1.4 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

/** Where Salty can point, with the dish where it is now. */
const targetsFor = (b: Bench): Record<string, THREE.Vector3> => ({
  goggles: SPOTS.goggles.clone().setY(0.03),
  balance: DISH_SPOTS.balance,
  dish: DISH_SPOTS[b.dishAt].clone().add(new THREE.Vector3(0, DISH.h, 0)),
  jar: SPOTS.jar.clone().setY(0.06),
  acid: SPOTS.acid.clone().setY(ACID_BOTTLE.h),
  hotplate: SPOTS.hotplate.clone().setY(HOT_PLATE.top),
  tongs: SPOTS.tongs.clone(),
  mat: SPOTS.mat.clone(),
  computer: SCREEN_AT,
});

export function StoichCanvas(props: {
  bench: Bench;
  view: StoichView;
  byTongs: boolean;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  radio: { channel: string; on: boolean };
  mark: Mark | null;
  readingBox: React.RefObject<HTMLElement | null> | null;
  table: ScreenTable;
  screen: React.ReactNode;
}) {
  const { bench, view, mark } = props;
  const v = variantOf(bench);
  const goal = useCallback((): CameraGoal => {
    const at = view === "computer" ? monitorView() : VIEWS[view];
    const shape = typeof window === "undefined" || view === "computer" ? 2 : window.innerWidth / window.innerHeight;
    // A narrow screen (a phone) steps back and looks straight at the thing: the cards are above it, not beside it.
    const narrow = Math.min(1.75, Math.max(1, 0.95 / shape));
    const target = at.target.clone();
    if (shape < 0.8 && view === "hotplate") {
      // Aimed above the dish, so it shows under the mole table.
      target.x = SPOTS.hotplate.x;
      target.y += 0.075;
    }
    if (shape < 0.8 && view === "balance") target.x = SPOTS.balance.x + 0.05;
    const pos = at.pos.clone().sub(at.target).multiplyScalar(narrow).add(target);
    return { pos, target, focusRange: FOCUS_RANGE[view] };
  }, [view]);
  const shows = balanceShows(bench);
  const text = shows.showing.toFixed(2);
  const reading = useMemo(() => () => ({ text, steady: shows.steady }), [text, shows.steady]);
  const targets = useMemo(() => targetsFor({ dishAt: bench.dishAt } as Bench), [bench.dishAt]);
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets }}
      benchBottle={false}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
      afterCamera={props.readingBox && <ScreenAnchor at={BALANCE_RIGHT} el={props.readingBox} dx={150} dy={60} />}
    >
      <group position={SPOTS.balance}>
        <Balance x={0} z={0} reading={reading} boat={null} />
      </group>
      <PowderJar formula={v.formula} name={v.name} scoops={bench.scoops} dishAt={bench.dishAt} />
      <HotPlate bench={bench} />
      <AcidBottle acidMol={bench.acidMol} dishAt={bench.dishAt} />
      <CoolingMat />
      <EvaporatingDish bench={bench} byTongs={props.byTongs} />
      {!bench.goggles && <Goggles />}
      <LabMonitor live={view === "computer"} table={props.table}>
        {props.screen}
      </LabMonitor>
      <RadioProp {...props.radio} />
      {mark && <PointerArrow at={mark.at} size={view === "overview" ? 1.6 : 1} />}
      {mark?.ring && <PulseRing at={mark.ring.at} radius={mark.ring.r} />}
    </LabStage>
  );
}
