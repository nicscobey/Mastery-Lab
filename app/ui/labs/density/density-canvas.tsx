"use client";

import { useFrame } from "@react-three/fiber";
import { Suspense, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import { balanceShows, levelML, type Bench } from "@/lib/labs/density/model";
import { Balance, WeighBoat } from "../equipment/balance/model";
import { SafetyGoggles } from "../equipment/goggles/model";
import { CYLINDER_100, cylinderLevelY } from "../equipment/graduated-cylinder/index";
import { MetalSample } from "../equipment/metal-sample/model";
import { SampleDish } from "../equipment/sample-dish/model";
import { WashBottle } from "../equipment/wash-bottle/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { actionElapsed, between } from "../shell/hands/keyframes";
import { SCREEN_AT, monitorView } from "../shell/monitor";
import { picks, usePick } from "../shell/pick";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { ScreenAnchor } from "../shell/stage/anchor";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { BALANCE_RIGHT, BEAKER_START_ML, GOGGLES_YAW, HEIGHTS, PAN_TOP, SPOTS, WASH_BOTTLE_YAW, sampleSpot, type Ring } from "./bench-layout";
import { CupSink, DensityMonitor, SampleSign } from "./bench-props";
import { ACTION_TIMES, CARRIES, RUNNING, actionKeys, actionShot, shownAction, type Shot, type DensityHandAction } from "./density-actions";
import { DensityHands } from "./density-hands";
import { EasedBeaker, EasedCylinder, WATER_LABEL, WaterInMotion } from "./water";

// Density on the shared lab stage (app/ui/labs/shell/stage/stage.tsx): the
// same room, light, camera, look-around, Salty, radio and finishing effects
// as titration. This file brings only density's equipment, its hands, where
// the camera goes for each view, and where Salty can point. It draws the
// bench as the model says it is; things glide to where the state puts them.

export type DensityView = "overview" | "balance" | "cylinder" | "computer";
export { BEAKER_START_ML };

export type DensityCanvasProps = {
  bench: Bench;
  beakerML: number;
  view: DensityView;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  /** The right hand's bench action, if any. */
  action: DensityHandAction | null;
  /** Salty, in guided mode. */
  salty: SaltyCue | null;
  /** The reading box, kept beside the balance's display or the cylinder's meniscus while it's open. */
  readingAnchor: { el: React.RefObject<HTMLElement | null>; at: "balance" | "cylinder" } | null;
  /** The two-button "Slide it in" / "Drop it in" choice, kept beside the cylinder's mouth. */
  choiceAnchor: React.RefObject<HTMLElement | null> | null;
  /** The radio's channel. */
  radio: { channel: string; on: boolean };
  /** The next thing to click, marked with a bobbing arrow (guided). */
  markAt: THREE.Vector3 | null;
  /** And a pulsing ring round its foot (guided). */
  ring: Ring | null;
  /** The Tare key is the next thing to press: it pulses (guided). */
  tareNext: boolean;
};

/** What Salty can point at (the names density's script uses). */
export const SALTY_TARGETS: Record<string, THREE.Vector3> = {
  goggles: SPOTS.goggles.clone().setY(0.03),
  balance: PAN_TOP.clone(),
  dish: SPOTS.dish.clone().setY(HEIGHTS.dish + 0.04),
  cylinder: SPOTS.cylinder.clone().setY(HEIGHTS.cylinder * 0.6),
  beaker: SPOTS.beaker.clone().setY(HEIGHTS.beaker),
  washBottle: SPOTS.washBottle.clone().setY(HEIGHTS.washBottle),
  towel: SPOTS.towel.clone().setY(0.02),
  computer: SCREEN_AT,
};

/** As titration's bench view (Salty, the windows, the radio and the computer all in it), a step closer: density's things are smaller. */
const OVERVIEW = { pos: new THREE.Vector3(0.02, 0.65, 1.86), target: new THREE.Vector3(0.02, 0.27, -0.08) };

/** Each view's camera, given the cylinder's level (eye level follows the meniscus). */
function viewFor(view: DensityView | Shot, mL: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (view) {
    case "balance":
      // Close on the display, from in front and above, so the pan (and what's on it) shows over the console.
      return { pos: new THREE.Vector3(SPOTS.balance.x + 0.02, 0.34, SPOTS.balance.z + 0.44), target: new THREE.Vector3(SPOTS.balance.x, 0.06, SPOTS.balance.z + 0.03) };
    case "cylinder": {
      // Eye level with the bottom of the meniscus: no parallax.
      const y = cylinderLevelY(mL);
      return { pos: new THREE.Vector3(SPOTS.cylinder.x, y, SPOTS.cylinder.z + 0.2), target: new THREE.Vector3(SPOTS.cylinder.x, y, SPOTS.cylinder.z) };
    }
    case "computer":
      return monitorView();
    // While a hand works (density-actions.ts, ACTION_SHOTS).
    case "goggles":
      return { pos: new THREE.Vector3(SPOTS.goggles.x + 0.13, 0.42, SPOTS.goggles.z + 0.61), target: SPOTS.goggles.clone().setY(0.05) };
    case "samples":
      return { pos: new THREE.Vector3(-0.08, 0.54, 1.3), target: new THREE.Vector3(-0.1, 0.15, 0) };
    case "at_cylinder":
      return { pos: new THREE.Vector3(0.06, 0.52, 1.27), target: new THREE.Vector3(0.06, 0.19, -0.05) };
    default:
      return { pos: OVERVIEW.pos.clone(), target: OVERVIEW.target.clone() };
  }
}

/** Depth of field: how many meters around the focus point stay sharp (none at the cylinder: the scale must be crisp). */
const SHOT_FOCUS_RANGE = 1.2;
const FOCUS_RANGE: Record<DensityView, number> = { overview: 3.5, balance: 0.5, cylinder: 6, computer: 0.6 };

/** How far each view lets the student turn, tilt and step in or out. */
export const ORBIT_LIMITS: Record<DensityView, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  balance: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.7, zoomMax: 1.4 },
  // Eye level is kept at the cylinder (no parallax error): turn only.
  cylinder: { yaw: 0.6, pitchMin: 0, pitchMax: 0, zoomMin: 0.75, zoomMax: 1.6 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function DensityCanvas(props: DensityCanvasProps) {
  const { view, bench } = props;
  const level = levelML(bench);
  const { action } = props;
  // Read every frame by the camera: a hand action's shot, else the view.
  const goal = useCallback((): CameraGoal => {
    const shot = actionShot(shownAction(action));
    return { ...viewFor(shot ?? view, level), focusRange: shot ? SHOT_FOCUS_RANGE : FOCUS_RANGE[view] };
  }, [view, level, action]);
  const sunk = bench.samples.findIndex((s) => s.at === "cylinder");
  const carriedSample = props.action?.sample;
  return (
    <LabStage
      quality={props.quality}
      fewerDots
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      benchBottle={false}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
      afterCamera={
        <>
          <Suspense fallback={null}>
            <DensityHands
              gloved
              resting={view === "overview"}
              action={props.action}
              quality={props.quality}
              held={{
                sample: carriedSample ?? 0,
                sampleML: carriedSample !== undefined ? bench.r.samples[carriedSample].volumeML : 15,
                beakerML: props.beakerML,
                cylinderML: level,
                sunk: sunk >= 0 ? { sample: sunk, volumeML: bench.r.samples[sunk].volumeML } : null,
              }}
            />
          </Suspense>
          {props.readingAnchor && (
            <ScreenAnchor
              // Past the balance's right edge, so the display and the Tare key stay in sight; past the
              // cylinder's, so the box never covers the scale or its numbers, however big the screen.
              at={props.readingAnchor.at === "balance" ? BALANCE_RIGHT : new THREE.Vector3(SPOTS.cylinder.x + CYLINDER_100.rOuter, cylinderLevelY(level), SPOTS.cylinder.z)}
              el={props.readingAnchor.el}
              dx={props.readingAnchor.at === "balance" ? 24 : 28}
              elseBelow={props.readingAnchor.at === "cylinder"}
            />
          )}
          {props.choiceAnchor && <ScreenAnchor at={SPOTS.cylinder.clone().setY(HEIGHTS.cylinder)} el={props.choiceAnchor} dx={50} dy={-20} />}
        </>
      }
    >
      <DensityBench {...props} />
    </LabStage>
  );
}

/** Density's equipment on the bench. */
function DensityBench(props: DensityCanvasProps) {
  const { bench, action } = props;
  const level = levelML(bench);
  const shows = balanceShows(bench);
  const text = shows.showing.toFixed(2);
  const balanceReading = useMemo(() => () => ({ text, steady: shows.steady }), [text, shows.steady]);
  const boatAt = bench.boat ? PAN_TOP : SPOTS.carried;
  // While the hand carries one of these, the one on the bench is hidden (it's in the hand).
  const beaker = useRef<THREE.Group>(null);
  const washBottle = useRef<THREE.Group>(null);
  const cylinder = useRef<THREE.Group>(null);
  const goggles = useRef<THREE.Group>(null);
  useFrame(() => {
    const shown = shownAction(action);
    const t = shown ? actionElapsed(shown) : -1;
    const inHand = shown && t >= ACTION_TIMES[shown.kind].carry[0] && t < ACTION_TIMES[shown.kind].carry[1] ? CARRIES[shown.kind] : null;
    if (beaker.current) beaker.current.visible = inHand !== "beaker";
    if (washBottle.current) washBottle.current.visible = inHand !== "washBottle";
    if (cylinder.current) cylinder.current.visible = inHand !== "cylinder";
    if (goggles.current) goggles.current.visible = inHand !== "goggles";
  });
  return (
    <>
      <group position={SPOTS.balance}>
        <Balance x={0} z={0} reading={balanceReading} boat={null} tareNext={props.tareNext} />
      </group>
      <Glide to={boatAt}>
        <Boat />
      </Glide>
      <group position={SPOTS.dish}>
        <SampleDish />
      </group>
      <SampleSign />
      <Towel />
      <CupSink />
      <DensityMonitor live={props.view === "computer"} rows={bench.rows} />
      <WaterInMotion action={action} levelML={level} />
      <group ref={cylinder} position={SPOTS.cylinder}>
        <EasedCylinder levelML={level} quality={props.quality} />
      </group>
      <group ref={beaker} position={SPOTS.beaker}>
        <EasedBeaker mL={props.beakerML} quality={props.quality} label={WATER_LABEL} />
      </group>
      <group ref={washBottle} position={SPOTS.washBottle} rotation={[0, WASH_BOTTLE_YAW, 0]}>
        <WashBottle quality={props.quality} />
      </group>
      {!bench.goggles && (
        <group ref={goggles}>
          <Goggles />
        </group>
      )}
      {bench.samples.map((s, i) => (
        <Sample key={i} i={i} bench={bench} action={action} wet={s.wet} />
      ))}
      <RadioProp {...props.radio} />
      {props.markAt && <PointerArrow at={props.markAt} size={2.2} />}
      {props.ring && <PulseRing at={props.ring.at} radius={props.ring.r} />}
    </>
  );
}

const held = (id: string) => () => picks.getState().held === id;

/**
 * A sample: it glides to where the bench says it is. While the hand
 * carries it, it follows the hand (hidden: the hand has a copy), so it's
 * let go where the hand let go and glides on from there. Picked up (to
 * choose where it goes), it's lifted a little.
 */
function Sample({ i, bench, action, wet }: { i: number; bench: Bench; action: DensityHandAction | null; wet: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const first = useRef(true);
  const letGo = useRef<DensityHandAction | null>(null);
  const id = `sample-${i + 1}`;
  const lifted = useSyncExternalStore(picks.subscribe, held(id), () => false);
  const to = sampleSpot(bench, i);
  const at = bench.samples[i].at;
  const inTheCylinder = at === "cylinder";
  if (lifted) to.y += 0.03;
  // Each sample's in-hand path, computed once per action.
  const keys = useMemo(() => (action && action.sample === i && CARRIES[action.kind] === "sample" ? actionKeys(action) : null), [action, i]);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const shown = shownAction(action);
    const t = shown ? actionElapsed(shown) : -1;
    const k = keys && shown?.sample === i ? keys : null;
    if (k && t >= ACTION_TIMES[shown!.kind].carry[0] && t < ACTION_TIMES[shown!.kind].carry[1]) {
      const { a, b, k: f } = between(k, t);
      if (a.pose !== "idle" && b.pose !== "idle") {
        g.position.lerpVectors(a.pose.p, b.pose.p, f);
        g.quaternion.slerpQuaternions(a.pose.q, b.pose.q, f);
      }
      g.visible = false;
      return;
    }
    // Just let go: it goes on from where the hand left it, even if a slow computer skipped the frames in between.
    // Until the lab has moved it there too, it waits (its old place would draw it back toward the dish, past the glass).
    if (k && action && t >= ACTION_TIMES[action.kind].carry[1]) {
      const moved = !action.from || to.distanceTo(action.from) > 1e-4;
      if (letGo.current !== action || !moved) {
        const { a } = between(k, ACTION_TIMES[action.kind].carry[1]);
        if (a.pose !== "idle") {
          g.position.copy(a.pose.p);
          g.quaternion.copy(a.pose.q);
        }
      }
      letGo.current = action;
      if (!moved) {
        g.visible = true;
        return;
      }
    }
    // In the cylinder as it's lifted and poured out: it goes with the cylinder (the hand has a copy).
    if (inTheCylinder && shown?.kind === "empty" && t >= ACTION_TIMES.empty.carry[0]) {
      g.visible = false;
      return;
    }
    // Out with the water: it's on the towel once the cylinder has emptied.
    if (at === "towel" && shown?.kind === "empty" && t < RUNNING.empty![0][1]) {
      g.position.copy(to);
      g.visible = false;
      return;
    }
    g.visible = true;
    if (first.current) {
      g.position.copy(to);
      first.current = false;
      return;
    }
    const e = 1 - Math.exp(-Math.min(dt, 0.05) * 7);
    g.position.lerp(to, e);
    g.quaternion.slerp(UPRIGHT, e);
  });
  return (
    <group ref={ref}>
      <MetalSample id={id} volumeML={bench.r.samples[i].volumeML} upright wet={wet} number={i + 1} easy={at === "dish" || at === "towel"} />
    </group>
  );
}
const UPRIGHT = new THREE.Quaternion();

/** A group that glides to `to` rather than jumping. */
function Glide({ to, children }: { to: THREE.Vector3; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const first = useRef(true);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    if (first.current) {
      g.position.copy(to);
      first.current = false;
      return;
    }
    g.position.lerp(to, 1 - Math.exp(-Math.min(dt, 0.05) * 7));
  });
  return <group ref={ref}>{children}</group>;
}

function Boat() {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("boat", ref);
  return (
    <group ref={ref} {...pick}>
      <WeighBoat />
    </group>
  );
}

function Towel() {
  const ref = useRef<THREE.Mesh>(null);
  const pick = usePick("towel", ref);
  return (
    <mesh ref={ref} {...pick} position={[SPOTS.towel.x, 0.0008, SPOTS.towel.z]} rotation={[-Math.PI / 2, 0, 0.05]} receiveShadow>
      <planeGeometry args={[0.2, 0.15]} />
      <meshStandardMaterial color="#f7f6f1" roughness={0.95} />
    </mesh>
  );
}

function Goggles() {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("goggles", ref);
  return (
    <group ref={ref} {...pick}>
      <SafetyGoggles x={SPOTS.goggles.x} z={SPOTS.goggles.z} yaw={GOGGLES_YAW} />
      {/* A generous, invisible hit area. */}
      <mesh position={[SPOTS.goggles.x, 0.03, SPOTS.goggles.z]}>
        <boxGeometry args={[0.2, 0.07, 0.14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
