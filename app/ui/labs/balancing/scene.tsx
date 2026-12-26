"use client";

import { RoundedBox } from "../shell/stage/rounded-box";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { leftCount, masses, pretty, speciesOf } from "@/lib/labs/balancing/chem";
import { shapeOf } from "@/lib/labs/balancing/plan";
import { canChange, displaysOf, type Need, type Stage, type StageAction } from "@/lib/labs/balancing/stage";
import type { Card, PartId } from "@/lib/labs/balancing/steps";
import type { BenchApi } from "../guided/kit";
import { READOUTS_AT, TANK_AT, glows } from "../guided/things";
import { Carried } from "../shell/hologram/carried";
import { BASE_HOLD, ballGrip, heldBy } from "../shell/hologram/grips";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HologramPad, padPlaces, padTop } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { PLAN_REACH, Particle, Plan } from "./plan";

// The balancing lab at the hologram table: the plan is in the light, and a
// model of each particle stands on a pad, in the equation's order, either
// side of a two-pan scale that tips to the heavier side. Drag a model into
// the light to add one to the plan, or drag one out of it to take it away.
// The scale runs the reaction.

export type BalanceApi = BenchApi<Stage, Need, Card, PartId>;

/** What to use next. Not while a whole equation is being worked out: where to start is the question then. */
export function nextThing({ need }: BalanceApi): string | null {
  if (!need || need.to === "subscript" || (need.to === "solve" && !need.only)) return null;
  if (need.to !== "run") return `s${need.only![0]}`;
  return "switch";
}

/** Every pad: the reactants, the scale, and the products. */
export function padsOut({ bench: { stage } }: BalanceApi): { id: string; at: THREE.Vector3 }[] {
  const ids = speciesOf(stage.eq).map((_, i) => `s${i}`);
  ids.splice(leftCount(stage.eq), 0, "switch");
  const places = padPlaces(ids.length);
  return ids.map((id, i) => ({ id, at: places[i] }));
}

export function BalanceScene({ api, act, on }: { api: BalanceApi; act: (a: StageAction) => boolean; on: boolean }) {
  const { stage } = api.bench;
  const list = speciesOf(stage.eq);
  const weights = masses(stage.eq, stage.n);
  const pads = padsOut(api);
  const work = useWorkspace({
    at: TANK_AT,
    reach: PLAN_REACH,
    change: (what, by) => act(what === "switch" ? { type: "run" } : { type: by > 0 ? "more" : "less", i: Number(what.slice(1)) }),
  });
  const [goingIn, match, comingOut] = displaysOf(stage, api.off, weights);
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <Plan key={stage.eq === "peroxide" ? "water" : stage.eq} stage={stage} pads={list.map((_, i) => padTop(pads.find((p) => p.id === `s${i}`)!.at))} />
      <HologramSpace at={TANK_AT} reach={PLAN_REACH} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} shown={[{ ...goingIn, w: 0.2 }, { ...match, w: 0.24 }, { ...comingOut, w: 0.2 }]} />
      </group>
      {pads.map(({ id, at }) => {
        if (id === "switch") {
          const tip = api.off.includes("counts") && !stage.ran ? 0 : (weights[0] - weights[1]) / Math.max(...weights);
          return (
            <group key={`switch ${at.x.toFixed(3)}`}>
              <HologramPad name="React" pickId="switch" what="switch" at={at} color="#ffc24a" onHold={work.pad}>
                <PanScale tip={tip} />
              </HologramPad>
              <Carried what="switch" pad={at} grip={SCALE_HOLD}>
                <PanScale tip={tip} />
              </Carried>
            </group>
          );
        }
        const i = Number(id.slice(1));
        const { formula } = list[i];
        const { w, h } = shapeOf(formula);
        const r = Math.min(0.015, 0.1 / w, 0.075 / h);
        const waits = api.guided && !!api.need && !canChange(api.need, i);
        return (
          <group key={`${formula} ${at.x.toFixed(3)} ${waits}`}>
            <HologramPad name={pretty(formula)} pickId={id} what={id} at={at} color={waits ? "#33566b" : "#59c8ff"} onHold={work.pad}>
              <group position={[0, 0.012 + (h * r) / 2, 0]} rotation={[0, 0.35, 0]}>
                <Particle formula={formula} r={r} />
              </group>
            </HologramPad>
            <Carried what={id} pad={at} grip={MOLECULE_HOLD}>
              <Particle formula={formula} r={0.022} />
            </Carried>
          </group>
        );
      })}
    </HologramTable>
  );
}

const SCALE_HOLD = heldBy(BASE_HOLD);
/** By its middle atom. */
const MOLECULE_HOLD = heldBy(ballGrip(0.022));
/** Mass in on the left pan, mass out on the right. `tip`: -1 to 1, positive when the left is heavier. */
function PanScale({ tip }: { tip: number }) {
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
    <group>
      <RoundedBox args={[0.07, 0.022, 0.056]} radius={0.006} position={[0, 0.011, 0]}>
        <meshStandardMaterial {...glows("#e4e8ec")} roughness={0.5} />
      </RoundedBox>
      <mesh position={[0, 0.042, -0.008]}>
        <cylinderGeometry args={[0.003, 0.004, 0.044, 16]} />
        <meshStandardMaterial {...glows("#c2952e")} roughness={0.3} metalness={0.7} />
      </mesh>
      <mesh position={[0, 0.0235, 0.012]}>
        <cylinderGeometry args={[0.013, 0.013, 0.006, 32]} />
        <meshStandardMaterial {...glows("#e0453a")} roughness={0.35} />
      </mesh>
      <group ref={beam} position={[0, 0.064, -0.008]} scale={0.85}>
        <mesh>
          <boxGeometry args={[0.1, 0.004, 0.005]} />
          <meshStandardMaterial {...glows("#c2952e")} roughness={0.3} metalness={0.7} />
        </mesh>
        {[-1, 1].map((k, i) => (
          <group key={k} position={[k * 0.047, 0, 0]} ref={(g) => void (pans.current[i] = g)}>
            {[-0.012, 0.012].map((x) => (
              <mesh key={x} position={[x / 2, -0.014, 0]} rotation={[0, 0, x > 0 ? 0.4 : -0.4]}>
                <cylinderGeometry args={[0.0005, 0.0005, 0.03, 6]} />
                <meshStandardMaterial {...glows("#8a6b22")} />
              </mesh>
            ))}
            <mesh position={[0, -0.029, 0]}>
              <cylinderGeometry args={[0.0175, 0.012, 0.005, 32]} />
              <meshStandardMaterial {...glows("#d6a83a")} roughness={0.3} metalness={0.7} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
