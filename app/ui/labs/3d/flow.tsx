"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BURETTE, TILE_TOP, flaskInnerRadius } from "./geometry";

// The stopcock, the liquid leaving the burette, and swirling the flask.
//
// Flow is counted in whole drops (0.05 mL), so the burette and the flask
// always agree: a drop leaves the burette the moment it forms at the tip,
// and lands in the flask a fraction of a second later.

export const DROP_ML = 0.05;

/** How far open the stopcock is (0 closed … 1 fully open) → mL per second. */
export function flowRate(open: number): number {
  if (open < 0.05) return 0;
  if (open < 0.4) {
    // Dropwise: from one drop every 2 s to 6 drops a second.
    const dropsPerSecond = 0.5 + ((open - 0.05) / 0.35) * 5.5;
    return dropsPerSecond * DROP_ML;
  }
  // A stream: 0.4 to 1.5 mL a second, like a real burette wide open (a full
  // burette empties in well under a minute).
  return 0.4 + ((open - 0.4) / 0.6) * 1.1;
}

export function flowLabel(open: number): string {
  if (open < 0.05) return "Closed";
  if (open < 0.18) return "Slow drops";
  if (open < 0.4) return "Fast drops";
  return open < 0.75 ? "Stream" : "Fully open";
}

/** Shared, per-frame motion of the flask and the right hand while swirling. */
export type SwirlMotion = {
  /** 0 = hand resting, 1 = hand gripping the flask neck. */
  grip: number;
  /** Swirl amplitude, 0…1 (starts once the hand has hold of the flask). */
  amp: number;
  phase: number;
  /** Current flask offset on the tile (m). */
  x: number;
  z: number;
};

export function useSwirlMotion(): SwirlMotion {
  return useMemo(() => ({ grip: 0, amp: 0, phase: 0, x: 0, z: 0 }), []);
}

/** Eases the hand to the flask when swirling starts, then circles the flask with it. */
export function SwirlDriver({ swirling, motion }: { swirling: React.RefObject<boolean>; motion: SwirlMotion }) {
  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05);
    advanceSwirl(motion, swirling.current, step);
  });
  return null;
}

function advanceSwirl(m: SwirlMotion, on: boolean, dt: number) {
  m.grip += ((on ? 1 : 0) - m.grip) * (1 - Math.exp(-dt * 4.5));
  const targetAmp = on ? Math.max(0, Math.min(1, (m.grip - 0.75) / 0.25)) : 0;
  m.amp += (targetAmp - m.amp) * (1 - Math.exp(-dt * 5));
  m.phase += dt * Math.PI * 2 * 1.6;
  const r = 0.007 * m.amp;
  m.x = Math.cos(m.phase) * r;
  m.z = Math.sin(m.phase) * r;
}

type Parcel = { y: number; v: number; visible: boolean };
const POOL = 24;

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

/**
 * Liquid leaving the burette at the stopcock's rate: individual drops (with
 * a ripple, and a pink swirl with phenolphthalein) or, opened wide, a
 * stream. Reports whole drops dispensed and landed in small batches.
 */
export function FlowSystem({
  stopcock,
  remainingDrops,
  surfaceY,
  swirls,
  swirling,
  motion,
  onFlow,
}: {
  stopcock: React.RefObject<number>;
  /** Whole drops left in the burette (to the 50.00 mL line). */
  remainingDrops: number;
  /** Height of the liquid surface the drops fall into (the flask's sample, or the waste beaker). */
  surfaceY: number;
  swirls: boolean;
  swirling: React.RefObject<boolean>;
  motion: SwirlMotion;
  onFlow: (dispensedDrops: number, landedDrops: number) => void;
}) {
  const acc = useRef(0);
  const pending = useRef({ dispensed: 0, landed: 0, since: 0 });
  const parcels = useRef<Parcel[]>([]);
  const remaining = useRef(remainingDrops);
  const surface = useRef(0);
  const swirlsRef = useRef(swirls);
  const lastFx = useRef(0);
  const dropMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const rippleMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const swirlMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const stream = useRef<THREE.Mesh>(null);
  const ripples = useRef(Array.from({ length: 8 }, () => ({ t: 0, active: false })));
  const swirlFx = useRef(Array.from({ length: 8 }, () => ({ t: 0, active: false, spin: 0 })));
  const tex = useMemo(() => swirlTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);

  useEffect(() => {
    // The parent's count already includes what we've reported.
    remaining.current = remainingDrops - pending.current.dispensed;
    surface.current = surfaceY;
    swirlsRef.current = swirls;
  });

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05);
    const rate = flowRate(stopcock.current);
    const streaming = rate >= 0.3;

    // New drops form at the tip.
    if (rate > 0 && remaining.current > 0) {
      acc.current += (rate * step) / DROP_ML;
      while (acc.current >= 1 && remaining.current > 0) {
        acc.current -= 1;
        remaining.current -= 1;
        pending.current.dispensed += 1;
        parcels.current.push({ y: BURETTE.tipY - 0.0025, v: streaming ? 0.4 : 0, visible: !streaming });
      }
    } else if (rate === 0) {
      acc.current = 0;
    }

    // Falling, and landing.
    const fxEvery = streaming ? 0.18 : 0;
    lastFx.current += step;
    parcels.current = parcels.current.filter((p) => {
      p.v += 9.8 * step;
      p.y -= p.v * step;
      if (p.y > surface.current) return true;
      pending.current.landed += 1;
      if (lastFx.current >= fxEvery) {
        lastFx.current = 0;
        const r = ripples.current.find((x) => !x.active);
        if (r) Object.assign(r, { t: 0, active: true });
        if (swirlsRef.current) {
          const s = swirlFx.current.find((x) => !x.active);
          if (s) Object.assign(s, { t: 0, active: true, spin: Math.random() * Math.PI * 2 });
        }
      }
      return false;
    });

    // Report in small batches (about 20 times a second).
    pending.current.since += step;
    if (pending.current.since > 0.05 && (pending.current.dispensed || pending.current.landed)) {
      const { dispensed, landed } = pending.current;
      pending.current = { dispensed: 0, landed: 0, since: 0 };
      onFlow(dispensed, landed);
    }

    // Draw: drops, stream, ripples, swirls.
    const visible = parcels.current.filter((p) => p.visible);
    dropMeshes.current.forEach((mesh, i) => {
      if (!mesh) return;
      const p = visible[i];
      mesh.visible = !!p;
      if (p) {
        mesh.position.set(0, p.y, 0);
        mesh.scale.set(1, 1 + Math.min(0.5, p.v * 0.25), 1);
      }
    });
    if (stream.current) {
      stream.current.visible = streaming && remaining.current > 0;
      if (stream.current.visible) {
        const top = BURETTE.tipY - 0.001;
        const length = Math.max(0.001, top - surface.current);
        stream.current.position.set(Math.sin(performance.now() / 70) * 0.0002, top - length / 2, 0);
        const w = 0.7 + rate * 1.2;
        stream.current.scale.set(w, length, w);
      }
    }
    const swirlLife = swirling.current ? 0.55 : 1.6; // swirling mixes the color away faster
    ripples.current.forEach((r, i) => {
      const mesh = rippleMeshes.current[i];
      if (!mesh) return;
      if (r.active) {
        r.t += step;
        if (r.t > 0.7) r.active = false;
      }
      mesh.visible = r.active;
      if (!r.active) return;
      const k = r.t / 0.7;
      mesh.position.set(motion.x * 0.3, surface.current + 0.0003, motion.z * 0.3);
      const s = 0.003 + k * 0.024;
      mesh.scale.set(s, s, s);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - k);
    });
    swirlFx.current.forEach((s, i) => {
      const mesh = swirlMeshes.current[i];
      if (!mesh) return;
      if (s.active) {
        s.t += step;
        if (s.t > swirlLife) s.active = false;
      }
      mesh.visible = s.active;
      if (!s.active) return;
      const k = s.t / swirlLife;
      mesh.position.set(motion.x, surface.current - 0.0006, motion.z);
      // Spreads out, but never past the liquid's edge (the glass at that height, less a margin).
      const edge = flaskInnerRadius(surface.current - TILE_TOP) - 0.003;
      const size = Math.min(edge, 0.012 + k * 0.05);
      mesh.scale.set(size, size, size);
      mesh.rotation.z = s.spin + k * 2.4 + motion.phase * 0.3 * motion.amp;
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
      {/* A thin stream when the stopcock is wide open (unit height, scaled each frame) */}
      <mesh ref={stream} visible={false} renderOrder={4}>
        <cylinderGeometry args={[0.0011, 0.0009, 1, 12, 1, true]} />
        <meshPhysicalMaterial color="#eef6ff" transparent opacity={0.5} roughness={0} clearcoat={1} depthWrite={false} />
      </mesh>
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
