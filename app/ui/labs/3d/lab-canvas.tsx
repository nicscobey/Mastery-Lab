"use client";

import { ContactShadows, Environment, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { DepthOfField, EffectComposer, N8AO, Vignette } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef } from "react";
import type { DepthOfFieldEffect } from "postprocessing";
import * as THREE from "three";
import { DROP_ML } from "@/lib/labs/titration/constants";
import type { RGBA } from "@/lib/labs/titration/indicators";
import {
  BASE_PLATE,
  BURETTE,
  BURETTE_TOP,
  BURETTE_Y0,
  ROD,
  TILE,
  TILE_TOP,
  flaskInnerRadius,
  flaskLiquidProfile,
  flaskLiquidTop,
  flaskShellProfile,
  meniscusY,
} from "./geometry";
import { DECAL_HEIGHT, DECAL_RADIUS, DECAL_TOP_MARGIN, createGraduationTexture } from "./graduation-texture";
import type { Quality } from "./quality";

export type View = "overview" | "burette" | "flask";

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
};

const HDRI = "/labs/titration/studio_small_08_1k.hdr";
const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

export function LabCanvas(props: LabCanvasProps) {
  const { quality } = props;
  return (
    <Canvas
      shadows="soft"
      dpr={quality === "high" ? [1, 2] : 1}
      gl={{ antialias: quality === "low", powerPreference: "high-performance", preserveDrawingBuffer: true }}
      camera={{ fov: 32, near: 0.01, far: 20, position: [0.36, 0.56, 1.62] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.0;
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
  return (
    <>
      <Environment files={HDRI} environmentIntensity={0.85} />
      <directionalLight
        position={[-0.7, 1.5, 0.9]}
        intensity={1.4}
        castShadow
        shadow-mapSize={high ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-0.6}
        shadow-camera-right={0.6}
        shadow-camera-top={1.1}
        shadow-camera-bottom={-0.3}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
      />
      <ambientLight intensity={0.08} />
      <Room />
      <RingStand />
      <Burette readingML={props.readingML} quality={props.quality} onView={props.onView} />
      <Flask
        volumeML={props.flaskVolumeML}
        color={props.liquidColor}
        quality={props.quality}
        onView={props.onView}
      />
      <DropSystem {...props} />
      <ContactShadows position={[0, 0.0004, 0]} scale={1.4} far={0.6} blur={2.4} opacity={0.45} resolution={high ? 1024 : 512} />
      <CameraRig view={props.view} readingML={props.readingML} focus={focus} dof={dof} />
      <FpsMeter fpsRef={props.fpsRef} />
      {high && (
        <EffectComposer multisampling={4}>
          <N8AO aoRadius={0.04} distanceFalloff={0.5} intensity={1.6} quality="medium" />
          {/* focusRange (meters in focus) is eased per view by CameraRig. */}
          <DepthOfField ref={dof} target={focus} focusRange={0.9} bokehScale={1.6} />
          <Vignette offset={0.3} darkness={0.45} />
        </EffectComposer>
      )}
    </>
  );
}

// ---------------------------------------------------------------- materials

function useGlass(quality: Quality, thickness: number) {
  return useMemo(() => {
    const m =
      quality === "high"
        ? new THREE.MeshPhysicalMaterial({
            transmission: 1,
            thickness,
            roughness: 0.02,
            ior: 1.5,
            color: new THREE.Color("#ffffff"),
            attenuationColor: new THREE.Color("#e6f2ec"),
            attenuationDistance: 0.6,
            specularIntensity: 1,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.2,
            side: THREE.DoubleSide,
          })
        : new THREE.MeshPhysicalMaterial({
            color: new THREE.Color("#eef5f8"),
            transparent: true,
            opacity: 0.16,
            roughness: 0.02,
            clearcoat: 1,
            envMapIntensity: 1.4,
            side: THREE.DoubleSide,
          });
    // Transparent liquid, drops and the printed scale render after the glass;
    // the glass mustn't hide them in the depth buffer.
    m.depthWrite = false;
    return m;
  }, [quality, thickness]);
}

// ---------------------------------------------------------------- room

/** Painted cinder-block wall: 400 × 200 mm blocks, running bond, recessed mortar. */
function blockWallTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024; // 4 blocks wide × 8 courses tall = 1.6 m × 1.6 m
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#e6e8e6";
  ctx.fillRect(0, 0, w, h);
  // Paint over block texture: faint speckle.
  for (let i = 0; i < 9000; i += 1) {
    const v = 214 + Math.floor(Math.random() * 30);
    ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v}, 0.35)`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  ctx.strokeStyle = "#c9ccca";
  ctx.lineWidth = 6;
  const bw = w / 4;
  const bh = h / 8;
  for (let row = 0; row <= 8; row += 1) {
    ctx.beginPath();
    ctx.moveTo(0, row * bh);
    ctx.lineTo(w, row * bh);
    ctx.stroke();
    const offset = row % 2 ? bw / 2 : 0;
    for (let col = 0; col <= 4; col += 1) {
      const x = col * bw + offset;
      ctx.beginPath();
      ctx.moveTo(x, row * bh);
      ctx.lineTo(x, (row + 1) * bh);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4 / 1.6, 2.4 / 1.6);
  tex.anisotropy = 8;
  return tex;
}

function Room() {
  const wall = useMemo(() => blockWallTexture(), []);
  useEffect(() => () => wall.dispose(), [wall]);
  return (
    <group>
      {/* Black epoxy countertop */}
      <mesh position={[0, -0.015, -0.05]} receiveShadow>
        <boxGeometry args={[3, 0.03, 0.8]} />
        <meshPhysicalMaterial
          color="#060708"
          roughness={0.42}
          clearcoat={0.35}
          clearcoatRoughness={0.35}
          envMapIntensity={0.55}
        />
      </mesh>
      {/* Painted block wall */}
      <mesh position={[0, 1.2, -0.45]} receiveShadow>
        <planeGeometry args={[4, 2.4]} />
        <meshStandardMaterial
          map={wall}
          bumpMap={wall}
          bumpScale={-0.6}
          color="#c9ccc9"
          roughness={0.95}
          envMapIntensity={0.35}
        />
      </mesh>
    </group>
  );
}

function RingStand() {
  const arm = useRef<THREE.Group>(null);
  const clampY = 0.62;
  useEffect(() => {
    arm.current?.lookAt(0, clampY, 0);
  }, []);
  const armLength = Math.hypot(ROD.x, ROD.z) - 0.012;
  return (
    <group>
      {/* Painted cast-iron base and chrome rod */}
      <mesh position={[BASE_PLATE.x, BASE_PLATE.h / 2, BASE_PLATE.z]} castShadow receiveShadow>
        <boxGeometry args={[BASE_PLATE.w, BASE_PLATE.h, BASE_PLATE.d]} />
        <meshStandardMaterial color="#23272d" roughness={0.55} metalness={0.25} />
      </mesh>
      <mesh position={[ROD.x, ROD.h / 2 + BASE_PLATE.h, ROD.z]} castShadow>
        <cylinderGeometry args={[ROD.r, ROD.r, ROD.h, 32]} />
        <meshStandardMaterial color="#c9ced3" roughness={0.12} metalness={1} />
      </mesh>
      {/* White tile */}
      <mesh position={[0, BASE_PLATE.h + TILE.h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[TILE.size, TILE.h, TILE.size]} />
        <meshPhysicalMaterial color="#f7f7f5" roughness={0.18} clearcoat={0.8} />
      </mesh>
      {/* Boss head and burette clamp */}
      <mesh position={[ROD.x, clampY, ROD.z]} castShadow>
        <boxGeometry args={[0.026, 0.03, 0.026]} />
        <meshStandardMaterial color="#3b4048" roughness={0.4} metalness={0.6} />
      </mesh>
      <group ref={arm} position={[ROD.x, clampY, ROD.z]}>
        <mesh position={[0, 0, armLength / 2]} castShadow>
          <boxGeometry args={[0.007, 0.009, armLength]} />
          <meshStandardMaterial color="#aeb5bc" roughness={0.25} metalness={1} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.0098, 0, armLength + 0.012]}>
            <mesh castShadow>
              <boxGeometry args={[0.004, 0.022, 0.03]} />
              <meshStandardMaterial color="#aeb5bc" roughness={0.25} metalness={1} />
            </mesh>
            <mesh position={[-side * 0.0026, 0, 0]}>
              <boxGeometry args={[0.0012, 0.02, 0.024]} />
              <meshStandardMaterial color="#1c1f22" roughness={0.9} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- burette

function hoverCursor() {
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      document.body.style.cursor = "";
    },
  };
}

function Burette({ readingML, quality, onView }: { readingML: number; quality: Quality; onView: (v: View) => void }) {
  const gl = useThree((s) => s.gl);
  const glass = useGlass(quality, 0.0015);
  const texture = useMemo(
    () => createGraduationTexture(quality === "high" ? 8192 : 4096, gl.capabilities.getMaxAnisotropy()),
    [quality, gl],
  );
  useEffect(() => () => texture.dispose(), [texture]);

  const { rInner, rOuter, tubeBottom, taperBottom, stemBottom, tipY, stopcockY } = BURETTE;
  const stemR = 0.0042;
  const stemIn = 0.0024;
  const shell = useMemo(
    () =>
      v2([
        [stemR, stemBottom],
        [stemR, taperBottom],
        [rOuter, tubeBottom],
        [rOuter, BURETTE_TOP - 0.004],
        [rOuter + 0.0009, BURETTE_TOP - 0.001],
        [rOuter + 0.0006, BURETTE_TOP],
        [rInner, BURETTE_TOP],
        [rInner, tubeBottom + 0.0005],
        [stemIn, taperBottom + 0.0003],
        [stemIn, stemBottom],
      ]),
    [rInner, rOuter, tubeBottom, taperBottom, stemBottom],
  );
  const tip = useMemo(
    () =>
      v2([
        [0.0036, stemBottom],
        [0.0019, tipY],
        [0.0009, tipY],
        [0.0021, stemBottom],
      ]),
    [stemBottom, tipY],
  );

  // Liquid column with a concave meniscus whose bottom is at the reading.
  const level = meniscusY(readingML);
  const rise = 0.0011;
  const rLiq = rInner - 0.00015;
  const curve: [number, number][] = Array.from({ length: 13 }, (_, i) => {
    const r = rLiq * (1 - i / 12);
    return [r, level + rise * (r / rLiq) ** 3] as [number, number];
  });
  const liquid = v2([
    [0, stemBottom],
    [stemIn - 0.0001, stemBottom],
    [stemIn - 0.0001, taperBottom + 0.0004],
    [rLiq, tubeBottom + 0.0007],
    ...curve,
  ]);
  const meniscus = v2(curve.map(([r, y]) => [r, y + 0.00004]));
  const tipLiquid = v2([
    [0, tipY + 0.0012],
    [0.0007, tipY + 0.0012],
    [0.002, stemBottom],
    [0, stemBottom],
  ]);
  const decalCenter = BURETTE_Y0 + DECAL_TOP_MARGIN - DECAL_HEIGHT / 2;

  return (
    <group
      name="burette"
      onClick={(e) => {
        e.stopPropagation();
        onView("burette");
      }}
      {...hoverCursor()}
    >
      {/* NaOH: faint, so the glass and meniscus read as in a real burette */}
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 48]} />
        <meshPhysicalMaterial color="#eaf3fb" transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
      <mesh renderOrder={1}>
        <latheGeometry args={[tipLiquid, 24]} />
        <meshPhysicalMaterial color="#eaf3fb" transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
      {/* The meniscus seen edge-on is a dark curved band */}
      <mesh renderOrder={2}>
        <latheGeometry args={[meniscus, 48]} />
        <meshBasicMaterial color="#132231" transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 64]} />
      </mesh>
      <mesh material={glass}>
        <latheGeometry args={[tip, 32]} />
      </mesh>
      {/* Printed scale */}
      <mesh position={[0, decalCenter, 0]} rotation={[0, Math.PI, 0]} renderOrder={3}>
        <cylinderGeometry args={[DECAL_RADIUS, DECAL_RADIUS, DECAL_HEIGHT, 128, 1, true]} />
        <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* PTFE stopcock: glass barrel, white PTFE key and handle (closed: across the tube) */}
      <mesh position={[0, stopcockY, 0]} rotation={[0, 0, Math.PI / 2]} material={glass}>
        <cylinderGeometry args={[0.0068, 0.0058, 0.03, 32]} />
      </mesh>
      <mesh position={[0, stopcockY, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0049, 0.0042, 0.04, 32]} />
        <meshPhysicalMaterial color="#f3f2ee" roughness={0.42} sheen={0.3} />
      </mesh>
      <mesh position={[0.024, stopcockY, 0]} castShadow>
        <boxGeometry args={[0.005, 0.008, 0.026]} />
        <meshPhysicalMaterial color="#f3f2ee" roughness={0.42} />
      </mesh>
      <mesh position={[-0.0215, stopcockY, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.0055, 0.0055, 0.006, 6]} />
        <meshStandardMaterial color="#e9e7e1" roughness={0.5} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- flask

function Flask({
  volumeML,
  color,
  quality,
  onView,
}: {
  volumeML: number;
  color: RGBA | null;
  quality: Quality;
  onView: (v: View) => void;
}) {
  const glass = useGlass(quality, 0.003);
  const shell = useMemo(() => v2(flaskShellProfile()), []);
  const top = flaskLiquidTop(volumeML);
  const liquid = useMemo(() => v2(flaskLiquidProfile(top)), [top]);

  // Colorless: a faint watery tint. With an indicator, blend toward its color.
  const a = color?.a ?? 0;
  const tint = new THREE.Color(
    `rgb(${Math.round(235 + ((color?.r ?? 235) - 235) * Math.min(1, a * 1.15))}, ${Math.round(
      243 + ((color?.g ?? 243) - 243) * Math.min(1, a * 1.15),
    )}, ${Math.round(250 + ((color?.b ?? 250) - 250) * Math.min(1, a * 1.15))})`,
  );

  const rTop = Math.max(0, flaskInnerRadius(top) - 0.0004);
  return (
    <group
      name="flask"
      position={[0, TILE_TOP, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onView("flask");
      }}
      {...hoverCursor()}
    >
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 72]} />
        <meshPhysicalMaterial
          color={tint}
          transparent
          opacity={0.2 + 0.55 * a}
          roughness={0.04}
          clearcoat={1}
          depthWrite={false}
        />
      </mesh>
      {/* The liquid's edge against the glass reads as a thin bright-and-dark line */}
      <mesh position={[0, top, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
        <torusGeometry args={[rTop, 0.0006, 8, 96]} />
        <meshBasicMaterial color="#7d93a3" transparent opacity={0.65} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 96]} />
      </mesh>
    </group>
  );
}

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
      return { pos: new THREE.Vector3(0.14, 0.2, 0.36), target: new THREE.Vector3(0, TILE_TOP + 0.078, 0) };
    default:
      return { pos: new THREE.Vector3(0.36, 0.56, 1.62), target: new THREE.Vector3(0.03, 0.44, -0.02) };
  }
}

function easeFocusRange(effect: DepthOfFieldEffect, goal: number, k: number) {
  effect.cocMaterial.focusRange += (goal - effect.cocMaterial.focusRange) * k;
}

/** Depth of field: how many meters around the focus point stay sharp. */
const FOCUS_RANGE: Record<View, number> = { overview: 1.2, burette: 0.14, flask: 0.32 };

function CameraRig({
  view,
  readingML,
  focus,
  dof,
}: {
  view: View;
  readingML: number;
  focus: THREE.Vector3;
  dof: React.RefObject<DepthOfFieldEffect | null>;
}) {
  const camera = useThree((s) => s.camera);
  const target = useRef(new THREE.Vector3(0, 0.38, -0.02));
  const look = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, dt) => {
    const goal = viewFor(view, readingML);
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.2);
    camera.position.lerp(goal.pos, k);
    target.current.lerp(goal.target, k);
    // Light mouse look (not at the burette, where the eye must stay level).
    const amount = view === "burette" ? 0 : view === "flask" ? 0.012 : 0.03;
    look.set(state.pointer.x * amount, state.pointer.y * amount * 0.6, 0).add(target.current);
    camera.lookAt(look);
    focus.copy(target.current);
    if (dof.current) easeFocusRange(dof.current, FOCUS_RANGE[view], k);
  });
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
