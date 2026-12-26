"use client";

import { RoundedBox } from "../shell/stage/rounded-box";
import * as THREE from "three";
import { ICE_WATER, bottleVolume, changeOf, changeWith, valuesOf, type Need, type Stage, type StageAction, type ToolId } from "@/lib/labs/gas/gas";
import type { Card, PartId } from "@/lib/labs/gas/steps";
import type { BenchApi } from "../guided/kit";
import { Beaker, HotPlate, READOUTS_AT, TANK_AT, TANK_REACH, glows } from "../guided/things";
import type { Shown } from "../guided/viewer";
import { Carried } from "../shell/hologram/carried";
import { BASE_HOLD, BEAKER_HOLD, CAN_HOLD, ballGrip, heldBy, type HeldBy } from "../shell/hologram/grips";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HologramPad, padPlaces } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { MagnifiedGas } from "./chamber";

// The gas laws lab at the hologram table: the gas is in the light, and what
// can be done to it stands on the pads: heat, ice, a piston, a gas tank and
// a pin. Drag one into the light and it happens. For the class's two
// demonstrations, the real bottle or can stands there too.

export type GasApi = BenchApi<Stage, Need, Card, PartId>;

export const TOOLS: Record<ToolId, { sign: string; button: string }> = {
  heat: { sign: "heat", button: "Heat it" },
  cool: { sign: "ice", button: "Cool it" },
  squeeze: { sign: "piston in", button: "Push the piston in" },
  release: { sign: "piston out", button: "Pull the piston out" },
  gas: { sign: "add gas", button: "Add 1 mole of gas" },
  vent: { sign: "let gas out", button: "Let 1 mole out" },
  pin: { sign: "pin", button: "Lock or free the piston" },
};
const ORDER: ToolId[] = ["heat", "cool", "squeeze", "release", "gas", "vent", "pin"];
/** The tools out on the table: in the guided run, only the ones this part is about. */
export function toolsOut({ bench: { stage }, need, guided }: GasApi): ToolId[] {
  if (!guided) return stage.scene === "cylinder" ? ORDER : stage.scene === "bottle" ? ["heat", "cool"] : ["cool"];
  if (stage.scene === "can") return ["cool"];
  if (need?.tool === "squeeze") return ["squeeze"];
  if (need?.tool === "gas") return ["gas"];
  return ["heat", "cool"];
}
export const works = (stage: Stage, id: ToolId) => !("refused" in changeWith(stage, id));
export const nextTool = ({ need }: GasApi): string | null => need?.tool ?? null;

/** Every pad: the tools, with the real bottle or can first. */
export function padsOut(api: GasApi): { id: ToolId | "demo"; at: THREE.Vector3 }[] {
  const ids = api.bench.stage.scene === "cylinder" ? toolsOut(api) : (["demo", ...toolsOut(api)] as const);
  const places = padPlaces(ids.length);
  return ids.map((id, i) => ({ id, at: places[i] }));
}

export function displaysOf(stage: Stage, off: readonly string[]): [Shown, Shown, Shown] {
  const v = valuesOf(stage);
  const change = changeOf(stage);
  const one = (title: string, k: "P" | "V" | "T"): Shown => ({ title, value: off.includes(k) ? null : v[k], change: change?.[k] ?? null });
  return [one("Pressure", "P"), one("Volume", "V"), one("Temperature", "T")];
}

export function GasScene({ api, act, on }: { api: GasApi; act: (a: StageAction) => boolean; on: boolean }) {
  const { stage } = api.bench;
  const work = useWorkspace({ at: TANK_AT, reach: TANK_REACH, locked: true, change: (what) => what !== "demo" && act({ type: "use", id: what as ToolId }) });
  const inWater = stage.scene !== "cylinder";
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <MagnifiedGas stage={stage} hide={api.off.includes("n")} />
      <HologramSpace at={TANK_AT} reach={TANK_REACH} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} h={0.106} shown={displaysOf(stage, api.off).map((d) => ({ ...d, w: 0.2 }))} />
      </group>
      {padsOut(api).map(({ id, at }) => {
        const name = id === "demo" ? stage.scene : inWater ? (id === "heat" ? "hot water" : "ice water") : TOOLS[id].sign;
        const thing = id === "demo" ? <Demo stage={stage} /> : inWater ? <Beaker color={id === "heat" ? "#ff9a66" : "#6db8f5"} ice={id === "cool"} /> : <Shape id={id} />;
        return (
          <group key={`${name} ${at.x.toFixed(3)}`}>
            <HologramPad name={name} pickId={id} what={id} at={at} color={id === "demo" ? "#ffc24a" : "#59c8ff"} onHold={work.pad}>
              {thing}
            </HologramPad>
            {id !== "demo" && (
              <Carried what={id} pad={at} grip={inWater ? HOLD.cool : HOLD[id]}>
                <group position={[0, -0.03, 0]}>{thing}</group>
              </Carried>
            )}
          </group>
        );
      })}
    </HologramTable>
  );
}

/** How the hand holds each tool. */
const HOLD: Record<ToolId, HeldBy> = {
  heat: heldBy(BASE_HOLD, -0.03),
  cool: heldBy(BEAKER_HOLD, -0.03),
  squeeze: heldBy(ballGrip(0.018), -0.006, -0.008),
  release: heldBy(ballGrip(0.018), -0.006, -0.008),
  gas: heldBy(CAN_HOLD, -0.03),
  vent: heldBy(CAN_HOLD, -0.03),
  pin: heldBy(ballGrip(0.007), -0.004),
};
const Steel = ({ color = "#9fb0bf" }: { color?: string }) => <meshStandardMaterial {...glows(color)} emissiveIntensity={0.35} metalness={0.4} roughness={0.4} />;
function Shape({ id }: { id: ToolId }) {
  switch (id) {
    case "heat":
      return <HotPlate />;
    case "cool":
      return (
        <>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.03, 0.025, 0.04, 36, 1, true]} />
            <meshStandardMaterial {...glows("#3f86c9")} side={THREE.DoubleSide} roughness={0.5} />
          </mesh>
          {[[-0.012, 0.004], [0.011, 0.008], [0.002, -0.012]].map(([x, z], i) => (
            <RoundedBox key={i} args={[0.019, 0.019, 0.019]} radius={0.003} position={[x, 0.034 + i * 0.002, z]} rotation={[0.3 * i, 0.6 * i, 0.2]}>
              <meshStandardMaterial {...glows("#eaf6ff")} roughness={0.15} />
            </RoundedBox>
          ))}
        </>
      );
    case "squeeze":
    case "release":
      return (
        <>
          <mesh position={[-0.008, 0.024, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.018, 0.018, 0.044, 32]} />
            <meshStandardMaterial {...glows("#dcebf4")} roughness={0.12} transparent depthWrite={false} opacity={0.55} />
          </mesh>
          <mesh position={[id === "squeeze" ? 0.002 : 0.012, 0.024, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.0165, 0.0165, 0.006, 32]} />
            <Steel color="#6d7f90" />
          </mesh>
          <mesh position={[0.024, 0.024, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.004, 0.004, id === "squeeze" ? 0.03 : 0.042, 16]} />
            <Steel />
          </mesh>
          <mesh position={[id === "squeeze" ? 0.038 : 0.046, 0.024, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.013, 0.013, 0.005, 24]} />
            <Steel color="#0a6ed1" />
          </mesh>
        </>
      );
    case "gas":
    case "vent":
      return (
        <>
          <mesh position={[0, 0.034, 0]}>
            <capsuleGeometry args={[0.017, 0.034, 10, 28]} />
            <Steel color={id === "gas" ? "#007a37" : "#a7b2bd"} />
          </mesh>
          <mesh position={[0, 0.075, 0]}>
            <cylinderGeometry args={[0.005, 0.007, 0.012, 18]} />
            <Steel />
          </mesh>
        </>
      );
    case "pin":
      return (
        <mesh position={[0, 0.026, 0]} rotation={[0, 0, 0.5]}>
          <capsuleGeometry args={[0.007, 0.036, 8, 18]} />
          <meshStandardMaterial {...glows("#d32f2f")} roughness={0.4} />
        </mesh>
      );
  }
}
/** The bottle or the can on the bench, as it looks from outside. */
function Demo({ stage }: { stage: Stage }) {
  if (stage.scene === "bottle") {
    const r = 0.012 + (bottleVolume(stage.T) - 0.5) * 0.13;
    const hot = stage.T > 300;
    return (
      <group scale={0.72}>
        <mesh position={[0, 0.017, 0]}>
          <cylinderGeometry args={[0.052, 0.046, 0.034, 44]} />
          <meshStandardMaterial {...glows(hot ? "#e9a184" : stage.T <= ICE_WATER ? "#9ccbf0" : "#dcebf4")} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.048, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 0.066, 32]} />
          <meshStandardMaterial {...glows("#e8f3f9")} roughness={0.1} transparent depthWrite={false} opacity={0.6} />
        </mesh>
        <mesh position={[0, 0.089, 0]}>
          <cylinderGeometry args={[0.008, 0.017, 0.018, 28]} />
          <meshStandardMaterial {...glows("#e8f3f9")} roughness={0.1} transparent depthWrite={false} opacity={0.6} />
        </mesh>
        <mesh position={[0, 0.096 + r * 0.95, 0]}>
          <sphereGeometry args={[r, 32, 24]} />
          <meshStandardMaterial {...glows("#e0517f")} roughness={0.3} />
        </mesh>
      </group>
    );
  }
  if (stage.scene === "cylinder") return null;
  return (
    <group scale={0.72}>
      {stage.crushed ? (
        <>
          <mesh position={[0, 0.016, 0]}>
            <cylinderGeometry args={[0.056, 0.05, 0.032, 44]} />
            <meshStandardMaterial {...glows("#9ccbf0")} roughness={0.15} />
          </mesh>
          <mesh position={[0, 0.052, 0]} rotation={[0.1, 0.4, 0.22]} scale={[0.5, 1, 0.85]}>
            <cylinderGeometry args={[0.022, 0.024, 0.06, 7, 4]} />
            <meshStandardMaterial {...glows("#c3ccd4")} metalness={0.6} roughness={0.35} flatShading />
          </mesh>
        </>
      ) : (
        <mesh position={[0, 0.037, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.074, 36]} />
          <meshStandardMaterial {...glows("#d5dde4")} metalness={0.6} roughness={0.3} />
        </mesh>
      )}
    </group>
  );
}
