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
import { Burette, type View } from "../equipment/burette/model";
import { Flask } from "../equipment/flask/model";
import { FlowSystem, SwirlDriver, useSwirlMotion } from "./flow";
import { FirstPersonHands, HANDS_LAYER } from "./hands";
import { BURETTE, TILE_TOP, flaskLiquidTop, meniscusY } from "./geometry";
import { HCL_AT, NAOH_AT, beakerLevel } from "./bench-layout";
import { GOGGLES_PICK, actionShot, shownAction, type HandAction, type Shot } from "./hand-actions";
import { FillFunnel, PointerArrow, ReagentBottles, SetupDriver, WasteBeaker, useSetupLayout, type ReagentClicks } from "./setup-props";
import { PickLabel } from "../shell/pick";
import { MONITOR, Monitor, type ResultsProps } from "./monitor";
import { isRich, type Quality } from "../shell/stage/quality";
import { RingStand } from "./ring-stand";
import { ReadyProbe } from "../shell/lab-loading";
import { Room, preloadRoom } from "../shell/room/room";
import type { FurStyle } from "../shell/salty/fur";
import { MainRender, Portrait } from "../shell/salty/portrait";
import { SALTY_LAYER, Salty, type PortraitPose } from "../shell/salty/salty";

export type { View };

export type LabCanvasProps = {
  readingML: number;
  /** The burette has NaOH in it (it starts empty). */
  buretteFilled: boolean;
  /** The sample is in the flask, and the flask under the burette (until then the waste beaker is). */
  sampleIn: boolean;
  /** Liquid run into the waste beaker, mL. */
  wasteML: number;
  /** The right hand's bench action, if any (the camera frames each part of it). */
  action: HandAction | null;
  /** The NaOH and HCl bottles. */
  reagents: ReagentClicks;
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
  /** The dialogue panel's portrait slot (drawn into only while it's on the page). */
  slot: React.RefObject<HTMLElement | null>;
  /** What the student's task is about: the camera keeps it out from behind the overlays (the tracker, his bubble). */
  keepClear: Target | null;
  /** Whether 3D Salty is in view (called when that changes): his portrait shows only when he isn't. */
  onVisible: (visible: boolean) => void;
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

// The room's lighting (Poly Haven's "Empty Play Room", CC0) as a gain map:
// an ordinary picture, a second picture of how much brighter each part really
// is, and the numbers to combine them, decoded on the graphics card. About a
// sixteenth of the old .hdr's size for the same light (scripts/labs/encode-lighting.mjs).
const LIGHTING = ["/labs/titration/lighting/room.webp", "/labs/titration/lighting/room-gain.webp", "/labs/titration/lighting/room.json"];

/**
 * Starts the room's downloads (its lighting, textures and the gloves) while
 * the student reads the start card. The textures go into the cache the room
 * reads; the lighting can only be decoded with the lab's renderer, so its
 * files are just fetched into the browser's cache.
 */
export function preloadLab(quality: Quality) {
  for (const file of LIGHTING) void fetch(file).catch(() => undefined);
  preloadRoom(quality);
}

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
  const layout = useSetupLayout(props.sampleIn);
  // Where falling NaOH lands: the sample in the flask, or the waste beaker standing in for it.
  const surfaceY = props.sampleIn ? TILE_TOP + flaskLiquidTop(props.flaskVolumeML) : TILE_TOP + beakerLevel(props.wasteML);
  return (
    <>
      <Environment files={LIGHTING} environmentIntensity={0.62} />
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
      <Burette readingML={props.readingML} filled={props.buretteFilled} stopcock={props.stopcock} quality={props.quality} />
      <Flask volumeML={props.flaskVolumeML} color={props.liquidColor} quality={props.quality} motion={motion} layout={layout} />
      {/* After pipetting, the flask moves once the pipette is out of the way. */}
      <SetupDriver sampleIn={props.sampleIn} layout={layout} delay={props.action?.kind === "hcl" ? 1.7 : 0} />
      <WasteBeaker layout={layout} wasteML={props.wasteML} quality={props.quality} />
      <ReagentBottles quality={props.quality} action={props.action} clicks={props.reagents} />
      <FillFunnel action={props.action} quality={props.quality} />
      <SwirlDriver swirling={props.swirling} motion={motion} />
      <Monitor show={props.view === "monitor"} results={props.results} />
      <FlowSystem
        stopcock={props.stopcock}
        remainingDrops={props.remainingDrops}
        surfaceY={surfaceY}
        swirls={props.swirls}
        swirling={props.swirling}
        motion={motion}
        onFlow={props.onFlow}
      />
      <ContactShadows position={[0.02, 0.0004, -0.05]} scale={[2.8, 0.8]} far={0.3} blur={3} opacity={0.32} resolution={rich ? 1024 : 512} />
      <CameraRig
        view={props.view}
        action={props.action}
        readingML={props.readingML}
        focus={focus}
        dof={dof}
        orbit={props.orbit}
        keepClear={salty?.keepClear && salty.keepClear !== "student" ? SALTY_TARGETS[salty.keepClear] : null}
      />
      <Suspense fallback={null}>
        <FirstPersonHands
          gloved={props.gloved}
          motion={motion}
          stopcock={props.stopcock}
          resting={props.view === "overview"}
          action={props.action}
          quality={props.quality}
        />
      </Suspense>
      <BenchProps {...props.bench} action={props.action} />
      {props.viewMark && <ViewMarker mark={props.viewMark} />}
      <PickLabel />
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
          />
          <Portrait slot={salty.slot} head={saltyHead} />
          <SaltyWatch head={saltyHead} onVisible={salty.onVisible} />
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

function easeFocusRange(effect: DepthOfFieldEffect, goal: number, k: number) {
  effect.cocMaterial.focusRange += (goal - effect.cocMaterial.focusRange) * k;
}

/**
 * Depth of field: how many meters around the focus point stay sharp. None
 * at the burette: the blurred window behind bleeds over the thin printed
 * numbers and lines, and the scale must be crisp to read.
 */
const FOCUS_RANGE: Record<View, number> = { overview: 3.5, burette: 6, flask: 0.36, monitor: 0.6, titrate: 0.5, indicators: 0.4 };
const SHOT_FOCUS_RANGE = 1.2;

/** Where the student is looking from: yaw/pitch (radians) and zoom around the current view. */
export type Orbit = { yaw: number; pitch: number; zoom: number };

/** How far each view lets the student turn, tilt and step in or out. */
export const ORBIT_LIMITS: Record<View, { yaw: number; pitchMin: number; pitchMax: number; zoomMin: number; zoomMax: number }> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  flask: { yaw: 0.7, pitchMin: -0.25, pitchMax: 0.45, zoomMin: 0.7, zoomMax: 1.4 },
  // Eye level is kept at the burette (no parallax error): turn only.
  burette: { yaw: 0.6, pitchMin: 0, pitchMax: 0, zoomMin: 0.75, zoomMax: 1.6 },
  monitor: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
  titrate: { yaw: 0.7, pitchMin: -0.25, pitchMax: 0.45, zoomMin: 0.7, zoomMax: 1.4 },
  indicators: { yaw: 0.6, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.7, zoomMax: 1.4 },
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
  action,
  readingML,
  focus,
  dof,
  orbit,
  keepClear,
}: {
  view: View;
  action: HandAction | null;
  readingML: number;
  focus: THREE.Vector3;
  dof: React.RefObject<DepthOfFieldEffect | null>;
  orbit: React.RefObject<Orbit>;
  keepClear: THREE.Vector3 | null;
}) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const target = useRef(OVERVIEW.target.clone());
  // The camera before any shift to clear the dialogue panel, and that shift.
  const base = useRef(OVERVIEW.pos.clone());
  const pan = useRef(new THREE.Vector3());
  const clear = useMemo<Clear>(() => ({ goal: new THREE.Vector3(), probe: new THREE.PerspectiveCamera(), p: new THREE.Vector3(), v: new THREE.Vector3(), rects: [], frame: 0 }), []);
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
    const shot = actionShot(shownAction(action));
    const goal = fixed ? { pos: new THREE.Vector3(...fixed.pos), target: new THREE.Vector3(...fixed.target) } : viewFor(shot ?? view, readingML);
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
    base.current.lerp(pos, k);
    target.current.lerp(goal.target, k);
    // Worked out from the unshifted camera, so the shift can't feed back on itself.
    panClear(camera as THREE.PerspectiveCamera, base.current, target.current, keepClear, dom, clear);
    pan.current.lerp(clear.goal, k);
    camera.position.copy(base.current).add(pan.current);
    camera.lookAt(pos.copy(target.current).add(pan.current));
    focus.copy(target.current);
    if (dof.current) easeFocusRange(dof.current, (shot ? SHOT_FOCUS_RANGE : FOCUS_RANGE[view]) * e.zoom, k);
  });
  return null;
}

/** Clear space round the target, beyond an overlay's edge (px). */
const CLEAR_MARGIN = 90;

/**
 * Where a point in the lab lands on the page (CSS px), seen from a camera;
 * null if it's behind the camera. The one on-screen check, for keeping the
 * task's object clear of the overlays and for whether Salty is in view.
 */
export function pagePoint(camera: THREE.Camera, at: THREE.Vector3, canvas: DOMRect, out: THREE.Vector3) {
  out.copy(at).project(camera);
  if (out.z > 1) return null;
  return { x: canvas.left + ((out.x + 1) / 2) * canvas.width, y: canvas.top + ((1 - out.y) / 2) * canvas.height };
}

/** Overlays the task's object must never be behind (Salty's bubble, the objective tracker): marked data-lab-overlay. */
function overlayRects(dom: HTMLCanvasElement) {
  const lab = dom.closest("[data-testid=lab-3d]");
  return lab ? [...lab.querySelectorAll("[data-lab-overlay]")].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0) : [];
}

type Clear = { goal: THREE.Vector3; probe: THREE.PerspectiveCamera; p: THREE.Vector3; v: THREE.Vector3; rects: DOMRect[]; frame: number };

const inside = (x: number, y: number, r: DOMRect) =>
  x > r.left - CLEAR_MARGIN && x < r.right + CLEAR_MARGIN && y > r.top - CLEAR_MARGIN && y < r.bottom + CLEAR_MARGIN;

/**
 * Sets `c.goal` to the camera shift (world space) that brings `at` out from
 * behind the overlays: the shortest move (right, left, up or down) past the
 * edge of the one it's behind that lands it clear of all of them and still
 * on screen. Zero when it's already clear. Measures the overlays every few
 * frames (they change size only when their text does).
 */
function panClear(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, target: THREE.Vector3, at: THREE.Vector3 | null, dom: HTMLCanvasElement, c: Clear) {
  c.goal.set(0, 0, 0);
  if (!at) return;
  if (c.frame++ % 6 === 0) c.rects = overlayRects(dom);
  if (!c.rects.length) return;
  const canvas = dom.getBoundingClientRect();
  const probe = c.probe;
  probe.copy(camera);
  probe.position.copy(pos);
  probe.lookAt(target);
  probe.updateMatrixWorld();
  const depth = c.v.copy(at).sub(pos).dot(probe.getWorldDirection(c.p));
  if (depth <= 0) return;
  const p = pagePoint(probe, at, canvas, c.p);
  if (!p) return;
  const behind = c.rects.find((r) => inside(p.x, p.y, r));
  if (!behind) return;
  const moves = [
    { dx: behind.right + CLEAR_MARGIN - p.x, dy: 0 },
    { dx: behind.left - CLEAR_MARGIN - p.x, dy: 0 },
    { dx: 0, dy: behind.top - CLEAR_MARGIN - p.y },
    { dx: 0, dy: behind.bottom + CLEAR_MARGIN - p.y },
  ].sort((a, b) => Math.abs(a.dx) + Math.abs(a.dy) - Math.abs(b.dx) - Math.abs(b.dy));
  const onScreen = (x: number, y: number) => x > canvas.left + 40 && x < canvas.right - 40 && y > canvas.top + 40 && y < canvas.bottom - 40;
  const move = moves.find((m) => onScreen(p.x + m.dx, p.y + m.dy) && !c.rects.some((r) => inside(p.x + m.dx + Math.sign(m.dx), p.y + m.dy + Math.sign(m.dy), r)));
  if (!move) return;
  // Pixels to meters at the target's depth; at most half the view's width.
  const perPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(probe.fov / 2))) / canvas.height;
  const limit = (canvas.width / 2) * perPx;
  const clamp = (v: number) => Math.max(-limit, Math.min(limit, v * perPx));
  // The camera moves the other way: left to move the target right on screen; up to move it down.
  c.goal.setFromMatrixColumn(probe.matrixWorld, 0).multiplyScalar(-clamp(move.dx));
  c.goal.add(c.v.setFromMatrixColumn(probe.matrixWorld, 1).multiplyScalar(clamp(move.dy)));
}

/**
 * Reports whether 3D Salty is in view: his head on screen, well inside the
 * edges and not behind an overlay (checked a few times a second; a change
 * must hold for a moment, so the portrait doesn't flicker at the edge).
 */
function SaltyWatch({ head, onVisible }: { head: React.RefObject<PortraitPose | null>; onVisible: (v: boolean) => void }) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const memory = useRef({ shown: null as boolean | null, since: 0, frame: 0, at: new THREE.Vector3(), out: new THREE.Vector3() });
  useFrame(({ clock }) => {
    const state = memory.current;
    const h = head.current?.head;
    if (!h || state.frame++ % 8 !== 0) return;
    const canvas = dom.getBoundingClientRect();
    h.getWorldPosition(state.at);
    const p = pagePoint(camera, state.at, canvas, state.out);
    const edge = 60;
    const seen =
      p !== null &&
      p.x > canvas.left + edge &&
      p.x < canvas.right - edge &&
      p.y > canvas.top + edge &&
      p.y < canvas.bottom - edge &&
      !overlayRects(dom).some((r) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom);
    const now = clock.elapsedTime;
    if (state.shown === null || seen === state.shown) {
      if (state.shown === null) onVisible(seen);
      state.shown = seen;
      state.since = now;
      return;
    }
    if (now - state.since > 0.35) {
      state.shown = seen;
      state.since = now;
      onVisible(seen);
    }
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
