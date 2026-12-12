"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ASIDE, BEAKER, FUNNEL, FUNNEL_TOP, HCL_AT, NAOH_AT, UNDER, beakerLevel } from "./bench-layout";
import { useGlass } from "./materials";
import { usePick } from "./pick";
import type { Quality } from "./quality";
import { ACTION_TIMES, actionElapsed, carrying, type HandAction } from "./hand-actions";
import { DROPPER_PINCH_YAW } from "./hand-pose";
import { REAGENT_BOTTLE, ReagentBottle } from "./room";

// Setting up the rough trial by hand: the NaOH and unknown HCl bottles (the
// student clicks them), the waste beaker that stands under the burette until
// the sample is in, the funnel used to fill the burette, and the dropper and
// pipette the hand carries. Also the arrow that points out an indicator
// bottle, and the swap that brings the flask under the burette.

const NAOH_LABEL: [string, string] = ["0.100 M", "NaOH"];
const HCL_LABEL: [string, string] = ["Unknown", "HCl"];

// ---------------------------------------------------------------- flask and beaker swap

/** Where the flask and the waste beaker are this frame (eased between their spots). */
export type SetupLayout = { flask: THREE.Vector3; beaker: THREE.Vector3; k: number; wait: number };
export function useSetupLayout(sampleIn: boolean): SetupLayout {
  return useMemo(
    () => ({ flask: (sampleIn ? UNDER : ASIDE).clone(), beaker: (sampleIn ? ASIDE : UNDER).clone(), k: sampleIn ? 1 : 0, wait: 0 }),
    // Only the starting layout; SetupDriver moves them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}


/**
 * Once the sample is in, the flask slides under the burette and the waste
 * beaker comes out, on curving paths so they pass each other. (A new trial
 * from the start puts them there at once.)
 */
export function SetupDriver({ sampleIn, layout, delay }: { sampleIn: boolean; layout: SetupLayout; /** Seconds to wait before moving (while the pipette leaves). */ delay: number }) {
  useFrame((_, dt) => advanceLayout(layout, sampleIn, delay, Math.min(dt, 0.05)));
  return null;
}

function advanceLayout(layout: SetupLayout, sampleIn: boolean, delay: number, step: number) {
  const goal = sampleIn ? 1 : 0;
  if (layout.k === goal) {
    layout.wait = 0;
  } else {
    layout.wait += step;
    if (layout.wait > (goal ? delay : 0)) layout.k = goal ? Math.min(1, layout.k + step / 1.1) : 0;
  }
  const k = layout.k * layout.k * (3 - 2 * layout.k);
  const bow = Math.sin(Math.PI * k);
  layout.flask.lerpVectors(ASIDE, UNDER, k);
  layout.flask.z += bow * 0.07;
  layout.flask.y += bow * 0.012;
  layout.beaker.lerpVectors(UNDER, ASIDE, k);
  layout.beaker.z -= bow * 0.07;
  layout.beaker.y += bow * 0.012;
}

// ---------------------------------------------------------------- waste beaker

/** A 250 mL beaker that catches what runs out while the burette is set. */
export function WasteBeaker({ layout, wasteML, quality }: { layout: SetupLayout; wasteML: number; quality: Quality }) {
  const group = useRef<THREE.Group>(null);
  const glass = useGlass(quality, 0.002);
  const profile = useMemo(
    () =>
      // One wall, rolled over at the rim; the floor is its own mesh. Overlapping
      // surfaces in one double-sided, depthless glass mesh (an inner and an
      // outer wall, a floor over a bottom) blend in triangle order and shimmer.
      [
        [0.034, 0],
        [0.036, 0.003],
        [0.036, 0.095],
        [0.038, 0.098],
        [BEAKER.rInner + 0.0005, 0.0985],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
    [],
  );
  useFrame(() => {
    group.current?.position.copy(layout.beaker);
  });
  const level = beakerLevel(wasteML);
  return (
    <group ref={group} name="waste-beaker">
      <mesh material={glass} castShadow>
        <latheGeometry args={[profile, 48]} />
      </mesh>
      <mesh material={glass} position={[0, BEAKER.floor, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.0355, 48]} />
      </mesh>
      {wasteML > 0.01 && (
        <mesh position={[0, (BEAKER.floor + level) / 2, 0]} renderOrder={1}>
          <cylinderGeometry args={[BEAKER.rInner - 0.0004, BEAKER.rInner - 0.0004, Math.max(0.0004, level - BEAKER.floor), 40]} />
          <meshPhysicalMaterial color="#e9f1f6" transparent opacity={0.3} roughness={0.05} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- reagent bottles

/** Clicking them: see pick.tsx (ids "naoh" and "hcl"). */
export type ReagentClicks = {
  /** The bottle the current task is about (a pulsing ring). */
  mark: "naoh" | "hcl" | null;
};

/** The two reagent bottles the student uses; hidden from the bench while carried. */
export function ReagentBottles({ quality, action, clicks }: { quality: Quality; action: HandAction | null; clicks: ReagentClicks }) {
  const naoh = useRef<THREE.Group>(null);
  const hcl = useRef<THREE.Group>(null);
  const pickNaOH = usePick("naoh", naoh);
  const pickHCl = usePick("hcl", hcl);
  useFrame(() => {
    if (naoh.current) naoh.current.visible = !carrying(action, "naoh");
  });
  const open = action?.kind === "hcl";
  return (
    <group>
      <group ref={naoh} {...pickNaOH}>
        <ReagentBottle x={NAOH_AT.x} z={NAOH_AT.z} label={NAOH_LABEL} cap="#00284d" quality={quality} />
      </group>
      <group ref={hcl} {...pickHCl}>
        <ReagentBottle x={HCL_AT.x} z={HCL_AT.z} label={HCL_LABEL} cap="#9f1d1d" quality={quality} open={open} />
      </group>
      {clicks.mark && (
        <>
          <PulseRing at={clicks.mark === "naoh" ? NAOH_AT : HCL_AT} radius={REAGENT_BOTTLE.r + 0.014} />
          <PointerArrow at={(clicks.mark === "naoh" ? NAOH_AT : HCL_AT).clone().setY(REAGENT_BOTTLE.h + 0.03)} size={2.6} />
        </>
      )}
    </group>
  );
}

/** A bottle carried in the hand (same model, at the origin). */
export function CarriedBottle({ quality }: { quality: Quality }) {
  return <ReagentBottle x={0} z={0} label={NAOH_LABEL} cap="#00284d" quality={quality} open />;
}

function PulseRing({ at, radius }: { at: THREE.Vector3; radius: number }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <mesh position={[at.x, 0.0015, at.z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
      <ringGeometry args={[radius, radius + 0.006, 64]} />
      <meshBasicMaterial ref={mat} color="#ffb020" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// ---------------------------------------------------------------- funnel and pour

/** The filling funnel in the burette's top, and the NaOH running into it, while the hand fills it. */
export function FillFunnel({ action, quality }: { action: HandAction | null; quality: Quality }) {
  const funnel = useRef<THREE.Group>(null);
  const stream = useRef<THREE.Mesh>(null);
  const glass = useGlass(quality, 0.0015);
  const profile = useMemo(
    () =>
      [
        [0.0032, 0],
        [0.0036, 0.018],
        [FUNNEL.rTop, FUNNEL.height],
        [FUNNEL.rTop - 0.0012, FUNNEL.height],
        [0.0024, 0.019],
        [0.002, 0],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
    [],
  );
  useFrame(() => {
    const t = action?.kind === "naoh" ? actionElapsed(action) : -1;
    if (funnel.current) funnel.current.visible = t >= 0 && t < ACTION_TIMES.naoh.end;
    if (stream.current) stream.current.visible = t > 2.3 && t < 3.15;
  });
  return (
    <group>
      <group ref={funnel} position={[0, FUNNEL.y, 0]} visible={false}>
        <mesh material={glass} castShadow>
          <latheGeometry args={[profile, 40]} />
        </mesh>
      </group>
      {/* The NaOH running from the bottle's mouth into the funnel. */}
      <mesh ref={stream} position={[0.004, FUNNEL_TOP - 0.004 + 0.012, 0]} visible={false} renderOrder={4}>
        <cylinderGeometry args={[0.0024, 0.0018, 0.03, 12, 1, true]} />
        <meshPhysicalMaterial color="#eef6ff" transparent opacity={0.55} roughness={0} clearcoat={1} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- dropper and pipette (carried)

/** An indicator dropper out of its bottle: glass tube, collar and rubber bulb. Origin at the tip. */
/**
 * The indicator dropper. Origin at the tip. `squeeze` (0…1, read each frame)
 * squashes the bulb between the thumb and index finger (along DROPPER_PINCH_YAW).
 */
export function Dropper({ squeeze }: { squeeze?: React.RefObject<number> }) {
  const squash = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!squash.current) return;
    const s = squeeze?.current ?? 0;
    // Pressed in by up to 1.6 mm a side (of 6.2 mm), bulging a little the other way.
    squash.current.scale.set(1 - 0.26 * s, 1, 1 + 0.1 * s);
  });
  const bulb = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i += 1) {
      const a = (i / 16) * Math.PI;
      pts.push(new THREE.Vector2(Math.max(0.0001, Math.sin(a) * 0.0062), 0.009 - Math.cos(a) * 0.012));
    }
    return new THREE.LatheGeometry(pts, 24);
  }, []);
  useEffect(() => () => bulb.dispose(), [bulb]);
  return (
    <group>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.0028, 0.0012, 0.06, 16]} />
        <meshPhysicalMaterial color="#f4f8fb" transparent opacity={0.5} roughness={0.05} clearcoat={1} />
      </mesh>
      <mesh position={[0, 0.064, 0]}>
        <cylinderGeometry args={[0.0078, 0.0078, 0.01, 24]} />
        <meshStandardMaterial color="#1c1d20" roughness={0.5} />
      </mesh>
      <group rotation={[0, -DROPPER_PINCH_YAW, 0]}>
        <group ref={squash}>
          <mesh geometry={bulb} position={[0, 0.069, 0]} rotation={[0, DROPPER_PINCH_YAW, 0]}>
            <meshPhysicalMaterial color="#232325" roughness={0.55} sheen={0.4} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/** A 25 mL volumetric pipette with a pipette filler on top. Origin at the tip; `fill` 0…1 shows the acid drawn up. */
export function Pipette({ fill }: { fill: React.RefObject<number> }) {
  const liquid = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!liquid.current) return;
    const f = fill.current ?? 0;
    liquid.current.visible = f > 0.01;
    liquid.current.scale.y = Math.max(0.001, f);
  });
  const profile = useMemo(
    () =>
      [
        [0.0012, 0],
        [0.0032, 0.03],
        [0.0034, 0.15],
        [0.011, 0.175],
        [0.011, 0.245],
        [0.0034, 0.27],
        [0.0034, 0.42],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
    [],
  );
  return (
    <group>
      <mesh>
        <latheGeometry args={[profile, 24]} />
        <meshPhysicalMaterial color="#f4f8fb" transparent opacity={0.35} roughness={0.04} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* The 25.00 mL mark. */}
      <mesh position={[0, 0.33, 0]}>
        <cylinderGeometry args={[0.0036, 0.0036, 0.0012, 20, 1, true]} />
        <meshBasicMaterial color="#1a2433" />
      </mesh>
      {/* Acid in the pipette, filling from the tip up to the mark. */}
      <group ref={liquid} visible={false}>
        <mesh position={[0, 0.165, 0]}>
          <cylinderGeometry args={[0.0028, 0.0028, 0.33, 12]} />
          <meshPhysicalMaterial color="#dfeaf3" transparent opacity={0.5} roughness={0.05} />
        </mesh>
        <mesh position={[0, 0.21, 0]}>
          <cylinderGeometry args={[0.0102, 0.0102, 0.068, 20]} />
          <meshPhysicalMaterial color="#dfeaf3" transparent opacity={0.4} roughness={0.05} />
        </mesh>
      </group>
      {/* Pipette filler: a red rubber bulb. */}
      <mesh position={[0, 0.445, 0]}>
        <sphereGeometry args={[0.014, 20, 14]} />
        <meshPhysicalMaterial color="#b3262d" roughness={0.5} sheen={0.4} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- arrow

/** A bobbing arrow pointing down at a spot on the bench (the indicator to pick). */
export function PointerArrow({ at, size = 1 }: { at: THREE.Vector3; size?: number }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    // A bounce: quick down to the tip, slower back up.
    if (group.current) group.current.position.y = at.y + 0.014 * size * Math.abs(Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <group ref={group} position={[at.x, at.y, at.z]} scale={size}>
      <mesh position={[0, 0.008, 0]} rotation={[Math.PI, 0, 0]} renderOrder={6}>
        <coneGeometry args={[0.009, 0.016, 24]} />
        <meshBasicMaterial color="#ffb020" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.03, 0]} renderOrder={6}>
        <cylinderGeometry args={[0.0032, 0.0032, 0.028, 16]} />
        <meshBasicMaterial color="#ffb020" toneMapped={false} />
      </mesh>
    </group>
  );
}
