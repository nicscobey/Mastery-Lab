"use client";

import { Suspense, useCallback, useMemo } from "react";
import * as THREE from "three";
import type { Target } from "@/lib/labs/titration/guide";
import type { IndicatorId, RGBA } from "@/lib/labs/titration/indicators";
import { BenchProps, GOGGLES_AT, indicatorBottleAt, type BenchPropsProps } from "./bench-props";
import { Burette, type View } from "../equipment/burette/model";
import { Flask } from "../equipment/flask/model";
import { FlowSystem, SwirlDriver, useSwirlMotion, type SwirlMotion } from "./flow";
import { FirstPersonHands } from "./hands";
import { BURETTE, TILE_TOP, flaskLiquidTop, meniscusY } from "./geometry";
import { HCL_AT, NAOH_AT, beakerLevel } from "./bench-layout";
import { GOGGLES_PICK, actionShot, shownAction, type HandAction, type Shot } from "./hand-actions";
import { FillFunnel, PointerArrow, ReagentBottles, SetupDriver, WasteBeaker, useSetupLayout, type ReagentClicks } from "./setup-props";
import { MONITOR, Monitor, type ResultsProps } from "./monitor";
import type { Quality } from "../shell/stage/quality";
import { RingStand } from "./ring-stand";
import { LabStage } from "../shell/stage/stage";
import { ScreenAnchor } from "../shell/stage/anchor";
import { mapLive, shallowEqual, useLive, type Live } from "../shell/live-store";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import type { SaltyCue } from "../shell/salty/salty-on-stage";

// Titration on the shared lab stage (app/ui/labs/shell/stage/stage.tsx): its
// equipment, its hands, where the camera goes for each view and hand action,
// and where Salty can point.

export type { View, SaltyCue, Orbit };

/**
 * The liquid as it runs: changes up to 20 times a second while the stopcock
 * is open, so it's read live (shell/live-store.ts) by the things that show
 * it (the burette, the flask, the waste beaker, the drops), not passed down
 * through the whole lab on every drop.
 */
export type FlowView = {
  readingML: number;
  /** Whole drops (0.05 mL) left in the burette. */
  remainingDrops: number;
  flaskVolumeML: number;
  /** Liquid run into the waste beaker, mL. */
  wasteML: number;
  liquidColor: RGBA | null;
};

export type LabCanvasProps = {
  flow: Live<FlowView>;
  /** The burette has NaOH in it (it starts empty). */
  buretteFilled: boolean;
  /** The sample is in the flask, and the flask under the burette (until then the waste beaker is). */
  sampleIn: boolean;
  /** The right hand's bench action, if any (the camera frames each part of it). */
  action: HandAction | null;
  /** The NaOH and HCl bottles. */
  reagents: ReagentClicks;
  /** How far open the stopcock is (0…1), read every frame. */
  stopcock: React.RefObject<number>;
  /** Held while the student swirls the flask. */
  swirling: React.RefObject<boolean>;
  /** Phenolphthalein: each drop makes a pink swirl where it lands. */
  swirls: boolean;
  view: View;
  quality: Quality;
  onDecline: () => void;
  onFlow: (dispensedDrops: number, landedDrops: number) => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  results: ResultsProps;
  /** Look-around state, shared with keyboard controls in the page. */
  orbit: React.RefObject<Orbit>;
  gloved: boolean;
  /** Things to click on the bench. */
  bench: BenchPropsProps;
  /** A view the current task needs, marked on its object with a bouncing arrow (when the object's in view). */
  viewMark: ViewMark | null;
  /** Salty, in guided mode. */
  salty: SaltyCue | null;
  /** The reading box, kept beside the meniscus while it's open. */
  readingAnchor?: React.RefObject<HTMLElement | null> | null;
  /** Called once, when everything has loaded and the lab has settled. */
  onReady: () => void;
};

export type ViewMark = "burette" | "flask" | "computer";

/**
 * Where the arrow marking each view's object points (its tip) and its turn
 * about the line of sight: the burette's from its right (its top is out of
 * the bench view), the flask's from above right (clear of the burette tip),
 * the computer's from above.
 */
const VIEW_MARKS: Record<ViewMark, { tip: THREE.Vector3; turn: number }> = {
  burette: { tip: new THREE.Vector3(0.014, 0.56, 0), turn: -Math.PI / 2 },
  flask: { tip: new THREE.Vector3(0.05, TILE_TOP + 0.105, 0.02), turn: -0.6 },
  computer: { tip: new THREE.Vector3(MONITOR.position.x, MONITOR.screenY + MONITOR.screenH / 2 + 0.03, MONITOR.position.z), turn: 0 },
};
const ORIGIN = new THREE.Vector3();

function ViewMarker({ mark }: { mark: ViewMark }) {
  const { tip, turn } = VIEW_MARKS[mark];
  return (
    <group position={tip} rotation={[0, 0, turn]}>
      <PointerArrow at={ORIGIN} size={2.6} />
    </group>
  );
}

/** What Salty can point at, in the lab. */
const SALTY_TARGETS: Record<Exclude<Target, "student">, THREE.Vector3> = {
  burette: new THREE.Vector3(0, 0.5, 0),
  stopcock: new THREE.Vector3(0, BURETTE.stopcockY, 0),
  flask: new THREE.Vector3(0, TILE_TOP + 0.07, 0),
  goggles: GOGGLES_AT.clone().setY(0.03),
  computer: new THREE.Vector3(MONITOR.position.x, MONITOR.screenY, MONITOR.position.z),
  indicator: indicatorBottleAt("phenolphthalein" satisfies IndicatorId).setY(0.05),
  naoh: NAOH_AT.clone().setY(0.1),
  hcl: HCL_AT.clone().setY(0.1),
};

export function LabCanvas(props: LabCanvasProps) {
  const { view, action, flow } = props;
  // The flask's swirl, shared by the flask, the drops and the hand that swirls it.
  const motion = useSwirlMotion();
  // Read every frame by the camera: a hand action's shot, else the view.
  const goal = useCallback((): CameraGoal => {
    const shot = actionShot(shownAction(action));
    return { ...viewFor(shot ?? view, flow.get().readingML), focusRange: shot ? SHOT_FOCUS_RANGE : FOCUS_RANGE[view] };
  }, [view, action, flow]);
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
      afterCamera={
        <>
          <Suspense fallback={null}>
            <FirstPersonHands
              gloved={props.gloved}
              motion={motion}
              stopcock={props.stopcock}
              resting={view === "overview"}
              action={action}
              quality={props.quality}
            />
          </Suspense>
          <BenchProps {...props.bench} action={action} />
          {props.viewMark && <ViewMarker mark={props.viewMark} />}
          {props.readingAnchor && <MeniscusAnchor flow={flow} el={props.readingAnchor} />}
        </>
      }
    >
      <Bench {...props} motion={motion} />
    </LabStage>
  );
}

/** Keeps the reading box just right of the meniscus, vertically centered on it. */
function MeniscusAnchor({ flow, el }: { flow: Live<FlowView>; el: React.RefObject<HTMLElement | null> }) {
  const readingML = useLive(flow, readingOf);
  const at = useMemo(() => new THREE.Vector3(), []);
  at.set(0, meniscusY(readingML), 0);
  return <ScreenAnchor at={at} el={el} dx={70} />;
}

/** Titration's equipment on the bench. */
function Bench(props: LabCanvasProps & { motion: SwirlMotion }) {
  const { motion } = props;
  const { flow, sampleIn } = props;
  const layout = useSetupLayout(sampleIn);
  // Where falling NaOH lands: the sample in the flask, or the waste beaker standing in for it.
  const drops = useMemo(
    () => mapLive(flow, (f) => ({ remainingDrops: f.remainingDrops, surfaceY: sampleIn ? TILE_TOP + flaskLiquidTop(f.flaskVolumeML) : TILE_TOP + beakerLevel(f.wasteML) })),
    [flow, sampleIn],
  );
  return (
    <>
      <RingStand />
      <LiveBurette flow={flow} filled={props.buretteFilled} stopcock={props.stopcock} quality={props.quality} />
      <LiveFlask flow={flow} quality={props.quality} motion={motion} layout={layout} />
      {/* After pipetting, the flask moves once the pipette is out of the way. */}
      <SetupDriver sampleIn={props.sampleIn} layout={layout} delay={props.action?.kind === "hcl" ? 1.7 : 0} />
      <LiveWasteBeaker flow={flow} layout={layout} quality={props.quality} />
      <ReagentBottles quality={props.quality} action={props.action} clicks={props.reagents} />
      <FillFunnel action={props.action} quality={props.quality} />
      <SwirlDriver swirling={props.swirling} motion={motion} />
      <Monitor show={props.view === "monitor"} results={props.results} />
      <FlowSystem
        stopcock={props.stopcock}
        live={drops}
        swirls={props.swirls}
        swirling={props.swirling}
        motion={motion}
        onFlow={props.onFlow}
      />
    </>
  );
}

// Each redraws on its own as the liquid runs (the rest of the bench doesn't).
const readingOf = (f: FlowView) => f.readingML;
const flaskOf = (f: FlowView) => ({ volumeML: f.flaskVolumeML, color: f.liquidColor });
const sameFlask = (a: ReturnType<typeof flaskOf>, b: ReturnType<typeof flaskOf>) => a.volumeML === b.volumeML && (a.color === b.color || (a.color !== null && b.color !== null && shallowEqual(a.color, b.color)));
const wasteOf = (f: FlowView) => f.wasteML;

function LiveBurette({ flow, ...rest }: { flow: Live<FlowView> } & Omit<React.ComponentProps<typeof Burette>, "readingML">) {
  return <Burette readingML={useLive(flow, readingOf)} {...rest} />;
}

function LiveFlask({ flow, ...rest }: { flow: Live<FlowView> } & Omit<React.ComponentProps<typeof Flask>, "volumeML" | "color">) {
  const { volumeML, color } = useLive(flow, flaskOf, sameFlask);
  return <Flask volumeML={volumeML} color={color} {...rest} />;
}

function LiveWasteBeaker({ flow, ...rest }: { flow: Live<FlowView> } & Omit<React.ComponentProps<typeof WasteBeaker>, "wasteML">) {
  return <WasteBeaker wasteML={useLive(flow, wasteOf)} {...rest} />;
}

// Centered on the burette stand.
const OVERVIEW = { pos: new THREE.Vector3(0.02, 0.66, 1.92), target: new THREE.Vector3(0.02, 0.3, -0.08) };

// ---------------------------------------------------------------- camera

function viewFor(view: View | Shot, readingML: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (view) {
    case "titrate":
      // Close in on the flask, the burette tip and the stopcock, to see the color change.
      return { pos: new THREE.Vector3(0.0, 0.27, 0.6), target: new THREE.Vector3(-0.02, 0.15, 0) };
    case "indicators":
      // The dropper bottles, close enough to read their labels.
      return { pos: new THREE.Vector3(0.19, 0.15, 0.6), target: new THREE.Vector3(0.17, 0.07, 0.2) };
    case "goggles":
      // Leaning in to pick up the goggles.
      return { pos: new THREE.Vector3(GOGGLES_PICK.x + 0.13, 0.42, GOGGLES_PICK.z + 0.61), target: GOGGLES_PICK.clone().setY(0.05) };
    case "bottles":
      // The reagent bottles.
      return { pos: new THREE.Vector3(-0.18, 0.46, 0.62), target: new THREE.Vector3(-0.36, 0.1, -0.2) };
    case "fill":
      // The top of the burette, where the NaOH is poured in (from above, so the arm comes in from below).
      return { pos: new THREE.Vector3(0.26, 1.14, 0.56), target: new THREE.Vector3(0.03, 0.86, 0) };
    case "pipette":
      // The HCl bottle and the flask beside the stand, from the left, so the forearm is seen from the side.
      return { pos: new THREE.Vector3(-1.0, 0.82, 0.5), target: new THREE.Vector3(-0.3, 0.33, -0.12) };
    case "burette": {
      // Eye level with the bottom of the meniscus: no parallax error.
      const y = meniscusY(readingML);
      return { pos: new THREE.Vector3(0, y, 0.17), target: new THREE.Vector3(0, y, 0) };
    }
    case "flask":
      return { pos: new THREE.Vector3(-0.04, 0.22, 0.5), target: new THREE.Vector3(0, TILE_TOP + 0.09, 0) };
    case "monitor": {
      // Square-on to the screen.
      const center = new THREE.Vector3(MONITOR.position.x, MONITOR.screenY, MONITOR.position.z);
      const normal = new THREE.Vector3(Math.sin(MONITOR.rotationY), 0, Math.cos(MONITOR.rotationY));
      const right = new THREE.Vector3(Math.cos(MONITOR.rotationY), 0, -Math.sin(MONITOR.rotationY));
      // The screen sits up and to the right, clear of Salty's panel (bottom left).
      const target = center.clone().addScaledVector(right, -0.09).add(new THREE.Vector3(0, -0.04, 0));
      return { pos: target.clone().addScaledVector(normal, 0.86), target };
    }
    default:
      return { pos: OVERVIEW.pos.clone(), target: OVERVIEW.target.clone() };
  }
}

/**
 * Depth of field: how many meters around the focus point stay sharp. None
 * at the burette: the blurred window behind bleeds over the thin printed
 * numbers and lines, and the scale must be crisp to read.
 */
const FOCUS_RANGE: Record<View, number> = { overview: 3.5, burette: 6, flask: 0.36, monitor: 0.6, titrate: 0.5, indicators: 0.4 };
const SHOT_FOCUS_RANGE = 1.2;

/** How far each view lets the student turn, tilt and step in or out. */
export const ORBIT_LIMITS: Record<View, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  flask: { yaw: 0.7, pitchMin: -0.25, pitchMax: 0.45, zoomMin: 0.7, zoomMax: 1.4 },
  // Eye level is kept at the burette (no parallax error): turn only.
  burette: { yaw: 0.6, pitchMin: 0, pitchMax: 0, zoomMin: 0.75, zoomMax: 1.6 },
  monitor: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
  titrate: { yaw: 0.7, pitchMin: -0.25, pitchMax: 0.45, zoomMin: 0.7, zoomMax: 1.4 },
  indicators: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.7, zoomMax: 1.4 },
};
