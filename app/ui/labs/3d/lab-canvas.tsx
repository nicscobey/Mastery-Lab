"use client";

import { ContactShadows, Environment, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { DepthOfField, EffectComposer, N8AO, Vignette } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef } from "react";
import type { DepthOfFieldEffect } from "postprocessing";
import * as THREE from "three";
import { DROP_ML } from "@/lib/labs/titration/constants";
import type { RGBA } from "@/lib/labs/titration/indicators";
import { Burette, type View } from "./burette";
import { Flask } from "./flask";
import { TitrationHands } from "./hands";
import { BURETTE, TILE_TOP, flaskLiquidTop, meniscusY } from "./geometry";
import { MONITOR, Monitor, type ResultsProps } from "./monitor";
import type { Quality } from "./quality";
import { RingStand } from "./ring-stand";
import { Room } from "./room";

export type { View };

export type LabCanvasProps = {
  readingML: number;
  /** NaOH asked for so far (the slider). Drops fall until the flask has it all. */
  targetML: number;
  /** NaOH that has landed in the flask. */
  landedML: number;
  flaskVolumeML: number;
  liquidColor: RGBA | null;
  /** Phenolphthalein: each drop makes a pink swirl where it lands. */
  swirls: boolean;
  view: View;
  onView: (view: View) => void;
  quality: Quality;
  onDecline: () => void;
  onLand: (mL: number, last: boolean) => void;
  onReset: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  results: ResultsProps;
  /** Look-around state, shared with keyboard controls in the page. */
  orbit: React.RefObject<Orbit>;
  gloved: boolean;
};

const HDRI = "/labs/titration/studio_small_08_1k.hdr";

export function LabCanvas(props: LabCanvasProps) {
  const { quality } = props;
  return (
    <Canvas
      shadows="soft"
      dpr={quality === "high" ? [1, 2] : 1}
      gl={{ antialias: quality === "low", powerPreference: "high-performance", preserveDrawingBuffer: true }}
      camera={{ fov: 32, near: 0.01, far: 30, position: OVERVIEW.pos.toArray() }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.08;
      }}
    >
      <PerformanceMonitor onDecline={props.onDecline} flipflops={1} />
      <Scene {...props} />
    </Canvas>
  );
}

function Scene(props: LabCanvasProps) {
  const focus = useMemo(() => new THREE.Vector3(0, 0.38, 0), []);
  const dof = useRef<DepthOfFieldEffect>(null);
  const high = props.quality === "high";
  const flowing = props.targetML > props.landedML + 1e-9;
  return (
    <>
      <Environment files={HDRI} environmentIntensity={0.85} />
      <directionalLight
        position={[-0.7, 1.6, 0.9]}
        intensity={1.4}
        castShadow
        shadow-mapSize={high ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-0.9}
        shadow-camera-right={1.1}
        shadow-camera-top={1.2}
        shadow-camera-bottom={-0.4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
      />
      <color attach="background" args={["#eef2f6"]} />
      <hemisphereLight args={["#f2f8ff", "#c9d2db", 0.55]} />
      <Room quality={props.quality} />
      <RingStand />
      <Burette readingML={props.readingML} flowing={flowing} quality={props.quality} onView={props.onView} />
      <Flask volumeML={props.flaskVolumeML} color={props.liquidColor} quality={props.quality} onView={props.onView} />
      <Monitor show={props.view === "monitor"} onView={props.onView} results={props.results} />
      <DropSystem {...props} />
      <ContactShadows position={[0.1, 0.0004, -0.05]} scale={[2.8, 0.8]} far={0.6} blur={2.4} opacity={0.4} resolution={high ? 1024 : 512} />
      <CameraRig view={props.view} readingML={props.readingML} focus={focus} dof={dof} orbit={props.orbit} />
      {(props.view === "flask" || props.view === "burette") && <TitrationHands gloved={props.gloved} flowing={flowing} />}
      <FpsMeter fpsRef={props.fpsRef} />
      {high && (
        <EffectComposer multisampling={4}>
          <N8AO aoRadius={0.05} distanceFalloff={0.6} intensity={1.6} quality="medium" />
          {/* focusRange (meters in focus) is eased per view by CameraRig. */}
          <DepthOfField ref={dof} target={focus} focusRange={1.4} bokehScale={1.6} />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
    </>
  );
}

const OVERVIEW = { pos: new THREE.Vector3(0.22, 0.66, 1.9), target: new THREE.Vector3(0.2, 0.3, -0.08) };

// ---------------------------------------------------------------- drops, ripples, swirls

type Falling = { y: number; v: number; vol: number; last: boolean };
const POOL = 16;

function swirlTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(236, 64, 160, 0.95)");
  g.addColorStop(0.45, "rgba(236, 64, 160, 0.45)");
  g.addColorStop(1, "rgba(236, 64, 160, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Spiral streaks.
  ctx.strokeStyle = "rgba(214, 40, 140, 0.8)";
  ctx.lineCap = "round";
  for (let arm = 0; arm < 3; arm += 1) {
    ctx.beginPath();
    for (let t = 0; t < 1; t += 0.01) {
      const angle = arm * ((Math.PI * 2) / 3) + t * Math.PI * 2.2;
      const r = t * size * 0.46;
      const x = size / 2 + Math.cos(angle) * r;
      const y = size / 2 + Math.sin(angle) * r;
      if (t === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineWidth = 7;
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function DropSystem({ targetML, landedML, flaskVolumeML, swirls, onLand, onReset }: LabCanvasProps) {
  const queue = useRef<{ vol: number; last: boolean }[]>([]);
  const falling = useRef<(Falling | null)[]>(Array.from({ length: POOL }, () => null));
  const ripples = useRef<{ t: number; active: boolean }[]>(Array.from({ length: 8 }, () => ({ t: 0, active: false })));
  const swirlState = useRef<{ t: number; active: boolean; spin: number }[]>(
    Array.from({ length: 8 }, () => ({ t: 0, active: false, spin: 0 })),
  );
  const scheduled = useRef(0); // mL queued or in the air
  const sinceSpawn = useRef(0);
  const landedRef = useRef(landedML);
  const surfaceRef = useRef(0);
  const swirlsRef = useRef(swirls);
  const dropMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const rippleMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const swirlMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const tex = useMemo(() => swirlTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);

  useEffect(() => {
    landedRef.current = landedML;
    surfaceRef.current = TILE_TOP + flaskLiquidTop(flaskVolumeML);
    swirlsRef.current = swirls;
  });

  // Turn slider changes into drops (at most 12 per change; a big jump is a stream).
  useEffect(() => {
    const unscheduled = targetML - (landedRef.current + scheduled.current);
    if (unscheduled > 1e-9) {
      const n = Math.max(1, Math.min(12, Math.round(unscheduled / DROP_ML)));
      for (let i = 0; i < n; i += 1) queue.current.push({ vol: unscheduled / n, last: false });
      scheduled.current += unscheduled;
    } else if (unscheduled < -1e-9) {
      queue.current = [];
      falling.current = falling.current.map(() => null);
      scheduled.current = 0;
      onReset();
    }
  }, [targetML, onReset]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05);
    sinceSpawn.current += step;
    if (queue.current.length && sinceSpawn.current > 0.13) {
      const slot = falling.current.findIndex((f) => f === null);
      if (slot >= 0) {
        const next = queue.current.shift()!;
        next.last = queue.current.length === 0;
        falling.current[slot] = { y: BURETTE.tipY - 0.0025, v: 0, vol: next.vol, last: next.last };
        sinceSpawn.current = 0;
      }
    }
    falling.current.forEach((f, i) => {
      const mesh = dropMeshes.current[i];
      if (!mesh) return;
      if (!f) {
        mesh.visible = false;
        return;
      }
      f.v += 9.8 * step;
      f.y -= f.v * step;
      mesh.visible = true;
      mesh.position.set(0, f.y, 0);
      mesh.scale.set(1, 1 + Math.min(0.5, f.v * 0.25), 1);
      if (f.y <= surfaceRef.current) {
        falling.current[i] = null;
        mesh.visible = false;
        scheduled.current = Math.max(0, scheduled.current - f.vol);
        if (f.last) scheduled.current = 0;
        onLand(f.vol, f.last);
        const r = ripples.current.find((x) => !x.active);
        if (r) Object.assign(r, { t: 0, active: true });
        if (swirlsRef.current) {
          const s = swirlState.current.find((x) => !x.active);
          if (s) Object.assign(s, { t: 0, active: true, spin: Math.random() * Math.PI * 2 });
        }
      }
    });
    ripples.current.forEach((r, i) => {
      const mesh = rippleMeshes.current[i];
      if (!mesh) return;
      if (!r.active) {
        mesh.visible = false;
        return;
      }
      r.t += step;
      const k = r.t / 0.7;
      if (k >= 1) {
        r.active = false;
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.position.y = surfaceRef.current + 0.0003;
      const s = 0.003 + k * 0.024;
      mesh.scale.set(s, s, s);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    });
    swirlState.current.forEach((s, i) => {
      const mesh = swirlMeshes.current[i];
      if (!mesh) return;
      if (!s.active) {
        mesh.visible = false;
        return;
      }
      s.t += step;
      const k = s.t / 1.6;
      if (k >= 1) {
        s.active = false;
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.position.y = surfaceRef.current - 0.0006;
      const size = 0.012 + k * 0.05;
      mesh.scale.set(size, size, size);
      mesh.rotation.z = s.spin + k * 2.4;
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k) ** 1.5;
    });
  });

  return (
    <group>
      {Array.from({ length: POOL }, (_, i) => (
        <mesh key={`d${i}`} ref={(m) => void (dropMeshes.current[i] = m)} visible={false} renderOrder={4}>
          <sphereGeometry args={[0.0023, 16, 12]} />
          <meshPhysicalMaterial color="#f2f8ff" transparent opacity={0.55} roughness={0} clearcoat={1} depthWrite={false} />
        </mesh>
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={`r${i}`} ref={(m) => void (rippleMeshes.current[i] = m)} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={5}>
          <ringGeometry args={[0.82, 1, 64]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={`s${i}`} ref={(m) => void (swirlMeshes.current[i] = m)} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={5}>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial map={tex} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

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
      return { pos: center.clone().addScaledVector(normal, 0.62), target: center };
    }
    default:
      return { pos: OVERVIEW.pos.clone(), target: OVERVIEW.target.clone() };
  }
}

function easeFocusRange(effect: DepthOfFieldEffect, goal: number, k: number) {
  effect.cocMaterial.focusRange += (goal - effect.cocMaterial.focusRange) * k;
}

/** Depth of field: how many meters around the focus point stay sharp. */
const FOCUS_RANGE: Record<View, number> = { overview: 1.6, burette: 0.14, flask: 0.32, monitor: 0.4 };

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
    const goal = viewFor(view, readingML);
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
