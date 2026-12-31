"use client";

import { ContactShadows, Environment, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { DepthOfField, EffectComposer, N8AO, Vignette } from "@react-three/postprocessing";
import type { DepthOfFieldEffect, EffectComposer as Composer } from "postprocessing";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { CameraRig, type CameraGoal, type Orbit, type OrbitLimits } from "../camera-rig";
import { ReadyProbe } from "../lab-loading";
import { PickLabel } from "../pick";
import { Room, preloadRoom } from "../room/room";
import type { SaltyStand } from "../salty/salty";
import { SaltyOnStage, type SaltyCue } from "../salty/salty-on-stage";
import { CompileAhead } from "./compile-ahead";
import { FewerDots, useFewerDots } from "./fewer-dots-step";
import { GlassArea } from "./glass-area";
import { HANDS_LAYER, SALTY_LAYER } from "./layers";
import { LeanEffects } from "./lean-effects";
import { isRich, type Quality } from "./quality";

// The stage every lab is played on (docs/labs/unified-lab-ux.md): the
// canvas, the room and its light, the camera, Salty, the picking label, the
// frame-rate meter, the ready check and the finishing effects (soft
// shadows in corners, depth of field, a vignette). The lab brings only its
// own equipment, as children, and says where the camera should be.

// The room's lighting (Poly Haven's "Empty Play Room", CC0) as a gain map:
// an ordinary picture, a second picture of how much brighter each part really
// is, and the numbers to combine them, decoded on the graphics card. About a
// sixteenth of the old .hdr's size for the same light (scripts/labs/encode-lighting.mjs).
const LIGHTING = ["/labs/room/lighting/room.webp", "/labs/room/lighting/room-gain.webp", "/labs/room/lighting/room.json"];

/**
 * Starts the room's downloads (its lighting and textures) while the student
 * reads the start card. The textures go into the cache the room reads; the
 * lighting can only be decoded with the lab's renderer, so its files are
 * just fetched into the browser's cache.
 */
export function preloadStage(quality: Quality) {
  for (const file of LIGHTING) void fetch(file).catch(() => undefined);
  preloadRoom(quality);
}

export type StageCamera = {
  /** The current view's name: a new view starts looking straight at its subject. */
  view: string;
  /** The current view's look-around limits. */
  limits: OrbitLimits;
  /** Where the camera should be now (called every frame). */
  goal: () => CameraGoal;
  /** Where the camera starts. */
  start: { pos: THREE.Vector3; target: THREE.Vector3 };
  /** Look-around state, shared with the lab's keyboard controls. */
  orbit: React.RefObject<Orbit>;
};

export type LabStageProps = {
  quality: Quality;
  camera: StageCamera;
  /** Salty, in guided mode; `targets` are where the lab's things are, by the names its script uses. */
  salty: { cue: SaltyCue; targets: Readonly<Record<string, THREE.Vector3>> } | null;
  /** Frames have been slow for a while: the lab steps its graphics down. */
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  /** Called once, when everything has loaded and the lab has settled. */
  onReady: () => void;
  /** The lab's own things on the bench. */
  children: React.ReactNode;
  /**
   * Things that must move after the camera each frame (the hands, which
   * ride with it), and what's drawn with them.
   */
  afterCamera?: React.ReactNode;
  /** The room's own wash bottle on the bench (decor); off for a lab that has a wash bottle of its own there. */
  benchBottle?: boolean;
  /** On Medium, draws fewer dots and builds the full-size picture from the frames before (fewer-dots.ts). */
  fewerDots?: boolean;
  /**
   * Somewhere other than the bright room (the hologram table's, with the
   * lights down): its own surfaces, how bright the lights are (1: as usual),
   * and the color past its walls. No shadows there: nothing would show them.
   * No finishing effects either: they'd add its light up differently, and
   * a hologram would be a third dimmer on High than on Low.
   */
  place?: { room: React.ReactNode; light: number; background: string; /** Where Salty stands there. */ stand?: SaltyStand };
};

export function LabStage(props: LabStageProps) {
  const { quality, onReady } = props;
  // Edges can only be smoothed on the canvas itself (Low) if it was made for
  // it, so when Auto steps down behind the loading card, it's made again.
  const wanted = quality === "low" || !!props.place;
  const [smooth, setSmooth] = useState(wanted);
  const [settled, setSettled] = useState(false);
  if (!settled && smooth !== wanted) setSmooth(wanted);
  const ready = useCallback(() => {
    setSettled(true);
    onReady();
  }, [onReady]);
  return (
    <Canvas
      key={smooth ? "smooth" : "plain"}
      // What "soft" turns into in three.js on the first frame; named from the start, so no shader is made twice.
      shadows="percentage"
      dpr={quality === "high" ? [1, 2] : quality === "medium" ? [1, 1.35] : 1}
      // Opaque canvas: nothing on the page behind can show through.
      gl={{ alpha: false, antialias: smooth, powerPreference: "high-performance", preserveDrawingBuffer: true }}
      // A finger on the canvas is the lab's: without this the browser takes a drag for a scroll partway, and cancels it.
      style={{ touchAction: "none" }}
      camera={{ fov: 32, near: 0.01, far: 30, position: props.camera.start.pos.toArray() }}
      onCreated={({ gl, camera }) => {
        camera.layers.enable(HANDS_LAYER);
        // AgX: softer highlights and more natural color than ACES.
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = 0.95;
      }}
    >
      {/* Sustained frames under ~40 fps (over about 3 s) count as a decline. */}
      <PerformanceMonitor onDecline={() => settled && props.onDecline()} bounds={() => [40, 58]} ms={300} iterations={10} flipflops={3} />
      <Scene {...props} onReady={ready} />
    </Canvas>
  );
}

function Scene(props: LabStageProps) {
  const focus = useMemo(() => new THREE.Vector3(0, 0.38, 0), []);
  const dof = useRef<DepthOfFieldEffect>(null);
  const composer = useRef<Composer | null>(null);
  const high = props.quality === "high";
  // On a Retina screen, half of High's size is already an ordinary screen's full detail.
  const retina = useThree((s) => s.viewport.dpr) >= 2;
  const rich = isRich(props.quality);
  const finish = rich && !props.place;
  const fewer = useFewerDots(!!props.fewerDots && finish && !high);
  const salty = props.salty;
  const keep = salty?.cue.keepClear;
  const place = props.place;
  const light = place?.light ?? 1;
  return (
    <>
      <Environment files={LIGHTING} environmentIntensity={0.62 * light} />
      <directionalLight
        // Nearly overhead, like the ceiling panels: shadows fall mostly
        // under things, short and soft, rather than raking across the bench.
        position={[-0.25, 2.4, 0.55]}
        intensity={1.15 * light}
        castShadow={!place}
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
      <color attach="background" args={[place?.background ?? "#dfe4ea"]} />
      <hemisphereLight args={["#eef3f8", "#b9c2cb", 0.3 * light]} ref={(l) => void l?.layers.enable(SALTY_LAYER)} />
      <Suspense fallback={null}>
        {place ? place.room : <Room quality={props.quality} benchBottle={props.benchBottle ?? true} />}
      </Suspense>
      {props.children}
      {!place && <ContactShadows position={[0.02, 0.0004, -0.05]} scale={[2.8, 0.8]} far={0.3} blur={3} opacity={0.32} resolution={rich ? 1024 : 512} />}
      <CameraRig {...props.camera} focus={focus} dof={dof} keepClear={keep ? (salty.targets[keep] ?? null) : null} />
      {props.afterCamera}
      <PickLabel />
      {salty && <SaltyOnStage cue={salty.cue} quality={props.quality} effects={finish} targets={salty.targets} stand={place?.stand} />}
      <ShadowsOnce />
      <LeanEffects composer={composer} />
      <FpsMeter fpsRef={props.fpsRef} />
      <CompileAhead quality={props.quality} composer={composer} />
      {rich && <GlassArea composer={composer} />}
      {fewer && <FewerDots composer={composer} />}
      <ReadyProbe quality={props.quality} onSlow={props.onDecline} onReady={props.onReady} />
      {finish && (
        <EffectComposer ref={composer} multisampling={high ? 4 : fewer ? 0 : 2}>
          <N8AO aoRadius={0.05} distanceFalloff={0.6} intensity={1.6} quality={high ? "medium" : "performance"} halfRes={!high || retina} />
          {/* focusRange (meters in focus) is eased per view by CameraRig. */}
          <DepthOfField ref={dof} target={focus} focusRange={1.4} bokehScale={1.6} />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
    </>
  );
}

/**
 * Shadows are drawn once a frame, with the lab itself. three.js would draw
 * them again for every extra drawing of the scene (the soft shadow under
 * things, the corner shading's own passes), which show no shadows.
 */
function shadowsWith(gl: THREE.WebGLRenderer, scene: THREE.Scene, due: (camera: THREE.Camera) => boolean) {
  const before = scene.onBeforeRender;
  gl.shadowMap.autoUpdate = false;
  scene.onBeforeRender = (_gl, _scene, camera) => {
    if (due(camera)) gl.shadowMap.needsUpdate = true;
  };
  return () => {
    scene.onBeforeRender = before;
    gl.shadowMap.autoUpdate = true;
  };
}

function ShadowsOnce() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  const due = useRef(true);
  useFrame(() => {
    due.current = true;
  });
  useEffect(
    () =>
      shadowsWith(gl, scene, (camera) => {
        const first = due.current && camera === get().camera;
        if (first) due.current = false;
        return first;
      }),
    [gl, scene, get],
  );
  return null;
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
