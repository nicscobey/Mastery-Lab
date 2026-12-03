"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BURETTE, BURETTE_TOP, BURETTE_Y0, meniscusY } from "./geometry";
import { DECAL_ARC, DECAL_RADIUS, DECAL_TOP_MARGIN, createGraduationSegments } from "./graduation-texture";
import { useGlass, useMaterial } from "./materials";
import type { Quality } from "./quality";
import { cuspTexture, schellbachTexture } from "./textures";

/** "titrate": the close-up the bench eases to while the stopcock is open; "indicators": the dropper bottles, close up. */
export type View = "overview" | "burette" | "flask" | "monitor" | "titrate" | "indicators";

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

export function hoverCursor() {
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

// The stripe covers this arc on the back of the tube (centered on −z).
const STRIPE_ARC = 0.9; // radians
const STRIPE_R = BURETTE.rOuter + 0.00008;

export function Burette({
  readingML,
  filled,
  stopcock,
  quality,
  onView,
}: {
  readingML: number;
  /** It starts empty, for the student to fill. */
  filled: boolean;
  /** How far open the stopcock is (0…1): turns the handle. */
  stopcock: React.RefObject<number>;
  quality: Quality;
  onView: (v: View) => void;
}) {
  const gl = useThree((s) => s.gl);
  const glass = useGlass(quality, 0.0015);
  // The printed scale, in six sharp segments (smaller on low quality).
  const segments = useMemo(
    () => createGraduationSegments(6, quality === "low" ? 1024 : 2048, gl.capabilities.getMaxAnisotropy()),
    [quality, gl],
  );
  const stripe = useMemo(() => {
    const t = schellbachTexture();
    t.wrapT = THREE.RepeatWrapping;
    return t;
  }, []);
  const cusp = useMemo(() => cuspTexture(), []);
  useEffect(
    () => () => {
      segments.forEach((s) => s.texture.dispose());
      stripe.dispose();
      cusp.dispose();
    },
    [segments, stripe, cusp],
  );

  const { rInner, rOuter, tubeBottom, taperBottom, stemBottom, tipY } = BURETTE;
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
  const decalTop = BURETTE_Y0 + DECAL_TOP_MARGIN;

  // Stripe runs from just above the 0 line to the bottom of the tube.
  const stripeTop = BURETTE_Y0 + 0.02;
  const stripeBottom = tubeBottom + 0.002;
  const stripeH = stripeTop - stripeBottom;
  useEffect(() => {
    stripe.repeat.set(1, stripeH / 0.01);
  }, [stripe, stripeH]);

  return (
    <group
      name="burette"
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 5) return; // a drag to look around, not a click
        onView("burette");
      }}
      {...hoverCursor()}
    >
      {/* Schellbach stripe on the back (opaque, so it refracts through the glass and liquid) */}
      <mesh position={[0, (stripeTop + stripeBottom) / 2, 0]}>
        <cylinderGeometry args={[STRIPE_R, STRIPE_R, stripeH, 24, 1, true, Math.PI - STRIPE_ARC / 2, STRIPE_ARC]} />
        <meshStandardMaterial map={stripe} roughness={0.5} side={THREE.DoubleSide} />
      </mesh>
      {/* …and its cusp at the meniscus */}
      <mesh position={[0, level, 0]} visible={filled}>
        <cylinderGeometry args={[STRIPE_R - 0.00004, STRIPE_R - 0.00004, 0.011, 24, 1, true, Math.PI - STRIPE_ARC / 2, STRIPE_ARC]} />
        <meshStandardMaterial map={cusp} roughness={0.5} side={THREE.DoubleSide} />
      </mesh>

      {/* NaOH: faint, so the glass and meniscus read as in a real burette */}
      <group visible={filled}>
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 48]} />
        <meshPhysicalMaterial color="#d6e6f2" transparent opacity={0.26} roughness={0.04} clearcoat={1} depthWrite={false} />
      </mesh>
      <mesh renderOrder={1}>
        <latheGeometry args={[tipLiquid, 24]} />
        <meshPhysicalMaterial color="#eaf3fb" transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
      {/* The meniscus seen edge-on is a dark curved band: two layers for weight */}
      <mesh renderOrder={2}>
        <latheGeometry args={[meniscus, 48]} />
        <meshBasicMaterial color="#0b1622" transparent opacity={0.78} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh renderOrder={2} position={[0, -0.00035, 0]}>
        <latheGeometry args={[meniscus, 48]} />
        <meshBasicMaterial color="#0b1622" transparent opacity={0.45} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* A thin bright rim where the meniscus meets the glass */}
      <mesh position={[0, level + rise + 0.0002, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={2}>
        <torusGeometry args={[rLiq, 0.00025, 6, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.7} depthWrite={false} />
      </mesh>
      </group>
      <mesh material={glass} castShadow>
        <latheGeometry args={[shell, 64]} />
      </mesh>
      <mesh material={glass}>
        <latheGeometry args={[tip, 32]} />
      </mesh>
      {/* Printed scale (front) */}
      {segments.map((s) => (
        <mesh key={s.top} position={[0, decalTop - s.top - s.height / 2, 0]} rotation={[0, Math.PI, 0]} renderOrder={3}>
          {/* Front arc only: u = 0.5 at θ = π, which the half-turn brings round to face +z */}
          <cylinderGeometry args={[DECAL_RADIUS, DECAL_RADIUS, s.height, 64, 1, true, Math.PI * (1 - DECAL_ARC), Math.PI * 2 * DECAL_ARC]} />
          {/* The ink writes depth (clear pixels are discarded), so depth of field
              sees it at the tube, in focus, not at the blurred window behind. */}
          <meshBasicMaterial map={s.texture} transparent alphaTest={0.02} toneMapped={false} />
        </mesh>
      ))}
      <Stopcock quality={quality} stopcock={stopcock} />
    </group>
  );
}

/** PTFE stopcock: flared glass barrel, tapered PTFE plug, paddle handle, washer and retaining nut. */
function Stopcock({ quality, stopcock }: { quality: Quality; stopcock: React.RefObject<number> }) {
  const glass = useGlass(quality, 0.002);
  const ptfe = useMaterial("ptfe");
  const nut = useMaterial("blueNut");
  const handle = useRef<THREE.Group>(null);
  const y = BURETTE.stopcockY;

  // Barrel: lathe around y, then laid along x.
  const barrel = useMemo(
    () =>
      v2([
        [0.0058, -0.0155],
        [0.0068, -0.0148],
        [0.0066, -0.012],
        [0.0071, 0],
        [0.0075, 0.012],
        [0.0078, 0.0145],
        [0.0069, 0.0152],
        [0.0052, 0.0152],
        [0.0049, -0.0155],
      ]),
    [],
  );
  const plug = useMemo(
    () =>
      v2([
        [0, -0.019],
        [0.0042, -0.019],
        [0.0044, -0.0155],
        [0.0051, 0.0155],
        [0.0054, 0.017],
        [0, 0.017],
      ]),
    [],
  );

  // Closed: paddle across the tube (along z). Open: along the tube (y).
  useFrame((_, dt) => {
    if (!handle.current) return;
    const goal = (stopcock.current ?? 0) * (Math.PI / 2);
    handle.current.rotation.x += (goal - handle.current.rotation.x) * (1 - Math.exp(-dt * 10));
  });

  // Turned 180° so the handle is on the left, where the left hand works it.
  return (
    <group position={[0, y, 0]} rotation={[0, Math.PI, 0]}>
      <mesh rotation={[0, 0, -Math.PI / 2]} material={glass}>
        <latheGeometry args={[barrel, 40]} />
      </mesh>
      <mesh rotation={[0, 0, -Math.PI / 2]} material={ptfe} castShadow>
        <latheGeometry args={[plug, 32]} />
      </mesh>
      {/* Handle: hub and a flat paddle with rounded ends */}
      <group ref={handle} position={[0.0185, 0, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={ptfe}>
          <cylinderGeometry args={[0.0052, 0.0056, 0.005, 28]} />
        </mesh>
        <RoundedBox args={[0.0042, 0.0075, 0.034]} radius={0.0018} smoothness={4} position={[0.0035, 0, 0]} material={ptfe} castShadow />
      </group>
      {/* Washer, threaded stub and knurled retaining nut */}
      <mesh position={[-0.0172, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={ptfe}>
        <cylinderGeometry args={[0.0058, 0.0058, 0.0012, 28]} />
      </mesh>
      <mesh position={[-0.0222, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={nut} castShadow>
        <cylinderGeometry args={[0.0062, 0.0062, 0.0075, 18]} />
      </mesh>
      <mesh position={[-0.0264, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={ptfe}>
        <cylinderGeometry args={[0.0026, 0.0026, 0.002, 16]} />
      </mesh>
    </group>
  );
}

