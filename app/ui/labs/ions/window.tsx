"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { ionOf, ionText, mix, solidColor, solutionColor, solutionOf, type IonId, type SolutionId } from "@/lib/labs/ions/chem";
import type { Stage } from "@/lib/labs/ions/stage";
import { drift, ionRadius, ionsFor, settled, type DrawnIon } from "@/lib/labs/ions/window";
import { Sign, reducedMotion } from "../guided/parts";
import { HYDROGEN, ION_COLORS, OXYGEN } from "./places";

// The magnified drop in the viewer's window (lib/labs/ions/window.ts says
// where everything is), and the round picture of the well as you'd see it.

/** `partner`: what will be added next, so the first solution already has the right number of ions. */
export function MagnifiedDrop({ stage, partner }: { stage: Stage; partner: SolutionId | null }) {
  // Pointing out the spectators changes nothing about where the ions are.
  const key = stage.kind === "well" ? `well ${stage.drops.join()}` : `crystal ${stage.id} ${stage.dissolved}`;
  const still = reducedMotion();
  const make = (before: readonly DrawnIon[]) => {
    const ions = ionsFor(stage, partner, before);
    return still ? settled(ions) : ions;
  };
  const [now, setNow] = useState(() => ({ key, ions: make([]) }));
  if (now.key !== key) setNow({ key, ions: make(now.ions) });
  return (
    <>
      <Drift ions={now.ions} still={still} />
      {now.ions.map((i) => (
        <IonModel key={i.key} ion={i} circled={stage.kind === "well" && stage.lit && i.spectator} />
      ))}
    </>
  );
}

function Drift({ ions, still }: { ions: DrawnIon[]; still: boolean }) {
  useFrame((_, dt) => {
    if (!still) drift(ions, Math.min(dt, 0.05));
  });
  return null;
}

function IonModel({ ion, circled }: { ion: DrawnIon; circled: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    ref.current?.position.set(ion.x, ion.y, 0);
  });
  const r = ionRadius(ion.id);
  return (
    <group ref={ref} position={[ion.x, ion.y, 0]}>
      <IonShape id={ion.id} r={r} />
      <Sign text={ionText(ion.id)} color="#ffffff" halo="#16202b" size={r * (ionOf(ion.id).poly && ion.id !== "OH" ? 1.25 : 1.4)} lift={r * 1.5} />
      {circled && (
        <mesh position={[0, 0, 0.001]}>
          <torusGeometry args={[r * 1.28, 0.0024, 10, 48]} />
          <meshBasicMaterial color="#ffd54a" toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

const ball = (color: string) => <meshPhysicalMaterial color={color} roughness={0.36} clearcoat={0.5} clearcoatRoughness={0.25} />;
/** One ball, or for a polyatomic ion its atoms, joined. */
export function IonShape({ id, r }: { id: IonId; r: number }) {
  if (!ionOf(id).poly)
    return (
      <mesh castShadow>
        <sphereGeometry args={[r * 0.96, 28, 20]} />
        {ball(ION_COLORS[id])}
      </mesh>
    );
  if (id === "OH")
    return (
      <>
        <mesh position={[-r * 0.2, 0, 0]} castShadow>
          <sphereGeometry args={[r * 0.78, 24, 18]} />
          {ball(OXYGEN)}
        </mesh>
        <mesh position={[r * 0.58, r * 0.3, 0]} castShadow>
          <sphereGeometry args={[r * 0.44, 20, 16]} />
          {ball(HYDROGEN)}
        </mesh>
      </>
    );
  const outer = id === "NO3" || id === "CO3" ? 3 : 4;
  const size = id === "NH4" ? 0.36 : 0.5;
  return (
    <>
      <mesh castShadow>
        <sphereGeometry args={[r * 0.58, 24, 18]} />
        {ball(ION_COLORS[id])}
      </mesh>
      {Array.from({ length: outer }, (_, i) => {
        const turn = Math.PI / 2 + (i * 2 * Math.PI) / outer;
        return (
          <mesh key={i} position={[Math.cos(turn) * r * 0.62, Math.sin(turn) * r * 0.62, -0.002]} castShadow>
            <sphereGeometry args={[r * size, 20, 16]} />
            {ball(id === "NH4" ? HYDROGEN : OXYGEN)}
          </mesh>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- what you'd see

export const CLEAR = "#dcebf4";
/** What a well holding these looks like from above. */
export function wellLook(drops: readonly SolutionId[]): { color: string | null; cloudy: boolean } {
  if (!drops.length) return { color: null, cloudy: false };
  const m = drops.length === 2 ? mix(drops[0], drops[1]) : null;
  if (m?.solid) return { color: solidColor(m.solid).hex, cloudy: true };
  return { color: drops.map((d) => solutionColor(solutionOf(d))).find(Boolean) ?? CLEAR, cloudy: false };
}
const FLECKS = [[-0.4, 0.3], [0.1, 0.5], [0.45, 0.1], [-0.15, -0.05], [0.25, -0.4], [-0.5, -0.3], [0.05, 0.15], [-0.1, -0.55], [0.55, -0.25]];
/** The well from above, at the top right of the window: what your eyes would see. */
export function WellPicture({ drops }: { drops: readonly SolutionId[] }) {
  const { color, cloudy } = wellLook(drops);
  const r = 0.036;
  return (
    <group position={[0.217, 0.078, 0]}>
      <mesh>
        <circleGeometry args={[r + 0.006, 48]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0.001]}>
        <circleGeometry args={[r, 48]} />
        <meshBasicMaterial color={color ?? "#eef0f1"} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0.0014]}>
        <ringGeometry args={[r - 0.0015, r, 48]} />
        <meshBasicMaterial color="#8d99a5" toneMapped={false} />
      </mesh>
      {cloudy &&
        FLECKS.map(([x, y], i) => (
          <mesh key={i} position={[x * r, y * r, 0.002]}>
            <circleGeometry args={[r * (0.13 + (i % 3) * 0.05), 20]} />
            <meshBasicMaterial color="#5b4a3a" transparent opacity={0.16} toneMapped={false} />
          </mesh>
        ))}
      <Sign text="the well" color="#ffffff" halo="#2c3f55" size={0.026} lift={0.004} offset={[0, -r - 0.02]} />
    </group>
  );
}
