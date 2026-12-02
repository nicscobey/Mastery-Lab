"use client";

import { ContactShadows, Environment, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { DepthOfField, EffectComposer, N8AO, Vignette } from "@react-three/postprocessing";
import { Suspense, useEffect, useMemo, useRef } from "react";
import type { DepthOfFieldEffect } from "postprocessing";
import * as THREE from "three";
import type { Gesture, Mood, Target } from "@/lib/labs/titration/guide";
import type { IndicatorId, RGBA } from "@/lib/labs/titration/indicators";
import { BenchProps, GOGGLES_AT, indicatorBottleAt, type BenchPropsProps } from "./bench-props";
import { Burette, type View } from "./burette";
import { Flask } from "./flask";
import { FlowSystem, SwirlDriver, useSwirlMotion } from "./flow";
import { FirstPersonHands, HANDS_LAYER } from "./hands";
import { BURETTE, TILE_TOP, meniscusY } from "./geometry";
import { MONITOR, Monitor, type ResultsProps } from "./monitor";
import { isRich, type Quality } from "./quality";
import { RingStand } from "./ring-stand";
import { ReadyProbe } from "./lab-loading";
import { Room } from "./room";
import type { FurStyle } from "./salty/fur";
import { MainRender, Portrait } from "./salty/portrait";
import { SALTY_LAYER, Salty, type PortraitPose } from "./salty/salty";

export type { View };

export type LabCanvasProps = {
  readingML: number;
  /** How far open the stopcock is (0…1), read every frame. */
  stopcock: React.RefObject<number>;
  /** Whole drops (0.05 mL) left in the burette. */
  remainingDrops: number;
  flaskVolumeML: number;
  /** Held while the student swirls the flask. */
  swirling: React.RefObject<boolean>;
  liquidColor: RGBA | null;
  /** Phenolphthalein: each drop makes a pink swirl where it lands. */
  swirls: boolean;
  view: View;
  onView: (view: View) => void;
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
  /** Salty, in guided mode. */
  salty: SaltyCue | null;
  /** Called once, when everything has loaded and the lab has settled. */
  onReady: () => void;
};

export type SaltyCue = {
  furStyle: FurStyle;
  mood: Mood;
  gesture: Gesture;
  at: Target | null;
  speaking: boolean;
  lineKey: number;
  watch: Target | null;
  voice: React.RefObject<number>;
  onClick: () => void;
  /** The dialogue panel's portrait slot. */
  slot: React.RefObject<HTMLElement | null>;
};

/** What Salty can point at, in the lab. */
const SALTY_TARGETS: Record<Exclude<Target, "student">, THREE.Vector3> = {
  burette: new THREE.Vector3(0, 0.5, 0),
  stopcock: new THREE.Vector3(0, BURETTE.stopcockY, 0),
  flask: new THREE.Vector3(0, TILE_TOP + 0.07, 0),
  goggles: GOGGLES_AT.clone().setY(0.03),
  computer: new THREE.Vector3(MONITOR.position.x, MONITOR.screenY, MONITOR.position.z),
  indicator: indicatorBottleAt("phenolphthalein" satisfies IndicatorId).setY(0.05),
};

const HDRI = "/labs/titration/empty_play_room_1k.hdr";

export function LabCanvas(props: LabCanvasProps) {
  const { quality } = props;
  return (
    <Canvas
      shadows="soft"
      dpr={quality === "high" ? [1, 2] : quality === "medium" ? [1, 1.35] : 1}
      // Opaque canvas: nothing on the page behind can show through.
      gl={{ alpha: false, antialias: quality === "low", powerPreference: "high-performance", preserveDrawingBuffer: true }}
      camera={{ fov: 32, near: 0.01, far: 30, position: OVERVIEW.pos.toArray() }}
      onCreated={({ gl, camera }) => {
        camera.layers.enable(HANDS_LAYER);
        // AgX: softer highlights and more natural color than ACES.
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = 0.95;
      }}
    >
      {/* Sustained frames under ~40 fps (over about 3 s) count as a decline. */}
      <PerformanceMonitor onDecline={props.onDecline} bounds={() => [40, 58]} ms={300} iterations={10} flipflops={3} />
      <Scene {...props} />
    </Canvas>
  );
}

function Scene(props: LabCanvasProps) {
  const focus = useMemo(() => new THREE.Vector3(0, 0.38, 0), []);
  const dof = useRef<DepthOfFieldEffect>(null);
  const high = props.quality === "high";
  const rich = isRich(props.quality);
  const motion = useSwirlMotion();
  const saltyHead = useRef<PortraitPose | null>(null);
  const salty = props.salty;
  return (
    <>
      <Environment files={HDRI} environmentIntensity={0.62} />
      <directionalLight
        // Nearly overhead, like the ceiling panels: shadows fall mostly
        // under things, short and soft, rather than raking across the bench.
        position={[-0.25, 2.4, 0.55]}
        intensity={1.15}
        castShadow
        // Salty's portrait camera sees only his layer; it needs the lights too.
        ref={(l) => void l?.layers.enable(SALTY_LAYER)}
        shadow-mapSize={rich ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-1.3}
        shadow-camera-right={1.3}
        shadow-camera-top={1}
        shadow-camera-bottom={-1}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
      />
      <color attach="background" args={["#dfe4ea"]} />
      <hemisphereLight args={["#eef3f8", "#b9c2cb", 0.3]} ref={(l) => void l?.layers.enable(SALTY_LAYER)} />
      <Suspense fallback={null}>
        <Room quality={props.quality} />
      </Suspense>
      <RingStand />
      <Burette readingML={props.readingML} stopcock={props.stopcock} quality={props.quality} onView={props.onView} />
      <Flask volumeML={props.flaskVolumeML} color={props.liquidColor} quality={props.quality} onView={props.onView} motion={motion} />
      <SwirlDriver swirling={props.swirling} motion={motion} />
      <Monitor show={props.view === "monitor"} onView={props.onView} results={props.results} />
      <FlowSystem
        stopcock={props.stopcock}
        remainingDrops={props.remainingDrops}
        flaskVolumeML={props.flaskVolumeML}
        swirls={props.swirls}
        swirling={props.swirling}
        motion={motion}
        onFlow={props.onFlow}
      />
      <ContactShadows position={[0.02, 0.0004, -0.05]} scale={[2.8, 0.8]} far={0.3} blur={3} opacity={0.32} resolution={rich ? 1024 : 512} />
      <CameraRig view={props.view} readingML={props.readingML} focus={focus} dof={dof} orbit={props.orbit} />
      <Suspense fallback={null}>
        <FirstPersonHands gloved={props.gloved} motion={motion} stopcock={props.stopcock} resting={props.view === "overview"} />
      </Suspense>
      <BenchProps {...props.bench} />
      {salty && (
        <Suspense fallback={null}>
          <Salty
            quality={props.quality}
            furStyle={salty.furStyle}
            mood={salty.mood}
            gesture={salty.gesture}
            at={salty.at}
            speaking={salty.speaking}
            lineKey={salty.lineKey}
            watch={salty.watch}
            voice={salty.voice}
            targets={SALTY_TARGETS}
            headRef={saltyHead}
            onClick={salty.onClick}
          />
          <Portrait slot={salty.slot} head={saltyHead} />
          {!rich && <MainRender />}
        </Suspense>
      )}
      <FpsMeter fpsRef={props.fpsRef} />
      <ReadyProbe onReady={props.onReady} />
      {rich && (
        <EffectComposer multisampling={high ? 4 : 2}>
          <N8AO aoRadius={0.05} distanceFalloff={0.6} intensity={1.6} quality={high ? "medium" : "performance"} halfRes={!high} />
          {/* focusRange (meters in focus) is eased per view by CameraRig. */}
          <DepthOfField ref={dof} target={focus} focusRange={1.4} bokehScale={1.6} />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
    </>
  );
}

// Centered on the burette stand.
const OVERVIEW = { pos: new THREE.Vector3(0.02, 0.66, 1.92), target: new THREE.Vector3(0.02, 0.3, -0.08) };

// ---------------------------------------------------------------- camera

function viewFor(view: View, readingML: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (view) {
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

function easeFocusRange(effect: DepthOfFieldEffect, goal: number, k: number) {
  effect.cocMaterial.focusRange += (goal - effect.cocMaterial.focusRange) * k;
}

/**
 * Depth of field: how many meters around the focus point stay sharp. None
 * at the burette: the blurred window behind bleeds over the thin printed
 * numbers and lines, and the scale must be crisp to read.
 */
const FOCUS_RANGE: Record<View, number> = { overview: 3.5, burette: 6, flask: 0.36, monitor: 0.6 };

/** Where the student is looking from: yaw/pitch (radians) and zoom around the current view. */
export type Orbit = { yaw: number; pitch: number; zoom: number };

/** How far each view lets the student turn, tilt and step in or out. */
export const ORBIT_LIMITS: Record<View, { yaw: number; pitchMin: number; pitchMax: number; zoomMin: number; zoomMax: number }> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  flask: { yaw: 0.7, pitchMin: -0.25, pitchMax: 0.45, zoomMin: 0.7, zoomMax: 1.4 },
  // Eye level is kept at the burette (no parallax error): turn only.
  burette: { yaw: 0.6, pitchMin: 0, pitchMax: 0, zoomMin: 0.75, zoomMax: 1.6 },
  monitor: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function clampOrbit(view: View, o: Orbit): Orbit {
  const l = ORBIT_LIMITS[view];
  return {
    yaw: Math.max(-l.yaw, Math.min(l.yaw, o.yaw)),
    pitch: Math.max(l.pitchMin, Math.min(l.pitchMax, o.pitch)),
    zoom: Math.max(l.zoomMin, Math.min(l.zoomMax, o.zoom)),
  };
}

function CameraRig({
  view,
  readingML,
  focus,
  dof,
  orbit,
}: {
  view: View;
  readingML: number;
  focus: THREE.Vector3;
  dof: React.RefObject<DepthOfFieldEffect | null>;
  orbit: React.RefObject<Orbit>;
}) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const target = useRef(OVERVIEW.target.clone());
  const eased = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const tmp = useMemo(() => ({ offset: new THREE.Vector3(), pos: new THREE.Vector3(), right: new THREE.Vector3() }), []);
  const viewRef = useRef(view);

  // A new view starts looking straight at its subject.
  useEffect(() => {
    viewRef.current = view;
    setOrbit(orbit, { yaw: 0, pitch: 0, zoom: 1 });
  }, [view, orbit]);

  // Drag to look around, scroll to step in or out.
  useEffect(() => {
    let dragging: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - dragging.x;
      const dy = e.clientY - dragging.y;
      dragging = { x: e.clientX, y: e.clientY };
      const o = orbit.current;
      setOrbit(orbit, clampOrbit(viewRef.current, { yaw: o.yaw - dx * 0.005, pitch: o.pitch + dy * 0.004, zoom: o.zoom }));
    };
    const up = () => {
      dragging = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbit.current;
      setOrbit(orbit, clampOrbit(viewRef.current, { ...o, zoom: o.zoom * Math.exp(e.deltaY * 0.0012) }));
    };
    dom.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    dom.addEventListener("wheel", wheel, { passive: false });
    return () => {
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      dom.removeEventListener("wheel", wheel);
    };
  }, [dom, orbit]);

  useFrame((_, dt) => {
    // Screenshot hook: a fixed camera set from the test scripts.
    const fixed = (window as unknown as { __labCam?: { pos: number[]; target: number[] } }).__labCam;
    const goal = fixed ? { pos: new THREE.Vector3(...fixed.pos), target: new THREE.Vector3(...fixed.target) } : viewFor(view, readingML);
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.2);
    const ko = 1 - Math.exp(-Math.min(dt, 0.1) * 9);
    const o = orbit.current;
    const e = eased.current;
    e.yaw += (o.yaw - e.yaw) * ko;
    e.pitch += (o.pitch - e.pitch) * ko;
    e.zoom += (o.zoom - e.zoom) * ko;
    // Turn the base camera position around the subject: yaw about the
    // vertical, pitch about the camera's horizontal axis, then zoom.
    const { offset, pos, right } = tmp;
    offset.copy(goal.pos).sub(goal.target);
    offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, e.yaw);
    right.set(offset.z, 0, -offset.x).normalize();
    if (right.lengthSq() > 0) offset.applyAxisAngle(right, -e.pitch);
    offset.multiplyScalar(e.zoom);
    pos.copy(goal.target).add(offset);
    camera.position.lerp(pos, k);
    target.current.lerp(goal.target, k);
    camera.lookAt(target.current);
    focus.copy(target.current);
    if (dof.current) easeFocusRange(dof.current, FOCUS_RANGE[view] * e.zoom, k);
  });
  return null;
}

function setOrbit(ref: React.RefObject<Orbit>, value: Orbit) {
  Object.assign(ref.current, value);
}

// ---------------------------------------------------------------- frame rate

function FpsMeter({ fpsRef }: { fpsRef: React.RefObject<HTMLSpanElement | null> }) {
  const frames = useRef(0);
  const elapsed = useRef(0);
  useFrame((_, dt) => {
    frames.current += 1;
    elapsed.current += dt;
    if (elapsed.current >= 0.5) {
      const fps = frames.current / elapsed.current;
      frames.current = 0;
      elapsed.current = 0;
      (window as unknown as { __labFps?: number }).__labFps = fps;
      if (fpsRef.current) fpsRef.current.textContent = fps.toFixed(0);
    }
  });
  return null;
}
