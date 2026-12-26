"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { leftCount, masses, pretty, speciesOf } from "@/lib/labs/balancing/chem";
import { canChange, displaysOf, type Need, type Stage } from "@/lib/labs/balancing/stage";
import type { Card, PartId } from "@/lib/labs/balancing/steps";
import { shapeOf } from "@/lib/labs/balancing/window";
import type { BenchApi } from "../guided/kit";
import { FRONT_Z } from "../guided/places";
import { Label, Viewer } from "../guided/viewer";
import { usePick } from "../shell/pick";
import { SCALE_AT, standX } from "./places";
import { Atom, PlanWindow } from "./window";

// The balancing lab's bench: the plan in the viewer's window, and in front of
// it a model of each particle (click one to add it to the plan), either side
// of a two-pan scale that tips to the heavier side of the equation. The
// scale's base is the React button.

export type BalanceApi = BenchApi<Stage, Need, Card, PartId>;

/** What to use next. Not while a whole equation is being worked out: where to start is the question then. */
export function nextThing({ need }: BalanceApi): string | null {
  if (!need || need.to === "subscript" || (need.to === "solve" && !need.only)) return null;
  if (need.to !== "run") return `s${need.only![0]}`;
  return "switch";
}

export function BalanceScene({ api }: { api: BalanceApi }) {
  const { stage } = api.bench;
  const list = speciesOf(stage.eq);
  const split = leftCount(stage.eq);
  const weights = masses(stage.eq, stage.n);
  return (
    <>
      <Viewer shown={displaysOf(stage, api.off, weights)} back="#3f6890">
        <group position={[0, 0.243, 0.004]}>
          <PlanWindow key={stage.eq === "peroxide" ? "water" : stage.eq} stage={stage} />
        </group>
      </Viewer>
      {list.map((s, i) => (
        <Stand key={`${stage.eq} ${i}`} id={`s${i}`} formula={s.formula} x={standX(i, split)} dim={api.guided && !!api.need && !canChange(api.need, i)} />
      ))}
      <PanScale tip={api.off.includes("counts") && !stage.ran ? 0 : (weights[0] - weights[1]) / Math.max(...weights)} />
    </>
  );
}

/** A particle's model on a stand, with its formula. */
function Stand({ id, formula, x, dim }: { id: string; formula: string; x: number; dim: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const { spots, w, h } = shapeOf(formula);
  const r = Math.min(0.012, 0.068 / w, 0.06 / h);
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <mesh position={[0, 0.005, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.026, 0.028, 0.01, 40]} />
          <meshStandardMaterial color={dim ? "#8b96a1" : "#46525f"} roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.02, 0]} castShadow>
          <cylinderGeometry args={[0.0018, 0.0018, 0.03, 12]} />
          <meshStandardMaterial color="#aeb8c2" roughness={0.35} metalness={0.6} />
        </mesh>
      </group>
      <group position={[0, 0.032 + (h * r) / 2, 0]}>
        {spots.map((s, i) => (
          <group key={i} position={[s.x * r, s.y * r, 0]}>
            <Atom piece={s.piece} r={r} />
          </group>
        ))}
      </group>
      <group position={[0, 0.012, 0.038]}>
        <Label text={pretty(formula)} width={0.066} size={formula.length > 6 ? 92 : 112} />
      </group>
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.074, 0.1, 0.09]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/** Mass in on the left pan, mass out on the right. `tip`: -1 to 1, positive when the left is heavier. */
function PanScale({ tip }: { tip: number }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("switch", ref);
  const beam = useRef<THREE.Group>(null);
  const pans = useRef<(THREE.Group | null)[]>([]);
  const goal = THREE.MathUtils.clamp(tip * 0.9, -0.26, 0.26);
  useFrame((_, dt) => {
    const b = beam.current;
    if (!b) return;
    b.rotation.z += (goal - b.rotation.z) * (1 - Math.exp(-Math.min(dt, 0.05) * 5));
    for (const p of pans.current) if (p) p.rotation.z = -b.rotation.z;
  });
  return (
    <group position={SCALE_AT} {...pick}>
      <group ref={ref}>
        <RoundedBox args={[0.07, 0.022, 0.056]} radius={0.006} position={[0, 0.011, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
        </RoundedBox>
        <mesh position={[0, 0.042, -0.008]} castShadow>
          <cylinderGeometry args={[0.003, 0.004, 0.044, 16]} />
          <meshStandardMaterial color="#c2952e" roughness={0.3} metalness={0.7} />
        </mesh>
        <mesh position={[0, 0.0235, 0.012]} castShadow>
          <cylinderGeometry args={[0.013, 0.013, 0.006, 32]} />
          <meshStandardMaterial color="#e0453a" roughness={0.35} />
        </mesh>
        <group ref={beam} position={[0, 0.064, -0.008]} scale={0.85}>
          <mesh castShadow>
            <boxGeometry args={[0.1, 0.004, 0.005]} />
            <meshStandardMaterial color="#c2952e" roughness={0.3} metalness={0.7} />
          </mesh>
          {[-1, 1].map((k, i) => (
            <group key={k} position={[k * 0.047, 0, 0]} ref={(g) => void (pans.current[i] = g)}>
              {[-0.012, 0.012].map((x) => (
                <mesh key={x} position={[x / 2, -0.014, 0]} rotation={[0, 0, x > 0 ? 0.4 : -0.4]}>
                  <cylinderGeometry args={[0.0005, 0.0005, 0.03, 6]} />
                  <meshStandardMaterial color="#8a6b22" />
                </mesh>
              ))}
              <mesh position={[0, -0.029, 0]} castShadow>
                <cylinderGeometry args={[0.0175, 0.012, 0.005, 32]} />
                <meshStandardMaterial color="#d6a83a" roughness={0.3} metalness={0.7} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
      <group position={[0, 0.012, 0.04]}>
        <Label text="React" width={0.06} size={104} />
      </group>
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.076, 0.1, 0.09]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
