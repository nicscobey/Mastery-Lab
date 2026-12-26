"use client";

import { RoundedBox } from "@react-three/drei";
import { useRef } from "react";
import * as THREE from "three";
import { ICE_WATER, bottleVolume, changeOf, changeWith, valuesOf, type Need, type Stage, type ToolId } from "@/lib/labs/gas/gas";
import type { Card, PartId } from "@/lib/labs/gas/steps";
import type { BenchApi } from "../guided/kit";
import { FRONT_Z } from "../guided/places";
import { Label, Viewer, type Shown } from "../guided/viewer";
import { usePick } from "../shell/pick";
import { MagnifiedGas } from "./window";

// The gas bench: the viewer with a magnified gas in it, and in front, what
// can be done to it: heat, ice, a piston, a gas tank and a pin.

export type GasApi = BenchApi<Stage, Need, Card, PartId>;

export const TOOLS: Record<ToolId, { sign: string; button: string }> = {
  heat: { sign: "Heat", button: "Heat it" },
  cool: { sign: "Cool", button: "Cool it" },
  squeeze: { sign: "Piston in", button: "Push the piston in" },
  release: { sign: "Piston out", button: "Pull the piston out" },
  gas: { sign: "Add gas", button: "Add 1 mole of gas" },
  vent: { sign: "Let out", button: "Let 1 mole out" },
  pin: { sign: "Pin", button: "Lock or free the piston" },
};
const ORDER: ToolId[] = ["heat", "cool", "squeeze", "release", "gas", "vent", "pin"];
/** The tools out on the bench: in the guided run, only the ones this part is about. */
export function toolsOut({ bench: { stage }, need, guided }: GasApi): ToolId[] {
  if (!guided) return stage.scene === "cylinder" ? ORDER : stage.scene === "bottle" ? ["heat", "cool"] : ["cool"];
  if (stage.scene === "can") return ["cool"];
  if (need?.tool === "squeeze") return ["squeeze"];
  if (need?.tool === "gas") return ["gas"];
  return ["heat", "cool"];
}
export const works = (stage: Stage, id: ToolId) => !("refused" in changeWith(stage, id));
export const toolX = (i: number, count: number) => (i - (count - 1) / 2) * (count > 5 ? 0.088 : 0.13);
export const nextTool = ({ need }: GasApi): string | null => need?.tool ?? null;

export function displaysOf(stage: Stage, off: readonly string[]): [Shown, Shown, Shown] {
  const v = valuesOf(stage);
  const change = changeOf(stage);
  const one = (title: string, k: "P" | "V" | "T"): Shown => ({ title, value: off.includes(k) ? null : v[k], change: change?.[k] ?? null });
  return [one("Pressure", "P"), one("Volume", "V"), one("Temperature", "T")];
}

export function GasScene({ api }: { api: GasApi }) {
  const { stage } = api.bench;
  const tools = toolsOut(api);
  const demo = stage.scene !== "cylinder";
  return (
    <>
      <Viewer shown={displaysOf(stage, api.off)} back="#5d8fbe">
        <group position={[0, 0.243, 0.004]}>
          <MagnifiedGas stage={stage} hide={api.off.includes("n")} />
        </group>
      </Viewer>
      {demo && <Demo stage={stage} />}
      {tools.map((id, i) => (
        <Tool key={id} id={id} x={(demo ? 0.17 : 0) + toolX(i, tools.length)} small={tools.length > 5} />
      ))}
    </>
  );
}
export const toolAt = (api: GasApi, i: number, count: number) => new THREE.Vector3((api.bench.stage.scene === "cylinder" ? 0 : 0.17) + toolX(i, count), 0, FRONT_Z);

const Steel = ({ color = "#8d99a5" }: { color?: string }) => <meshStandardMaterial color={color} metalness={0.5} roughness={0.4} />;
function Shape({ id }: { id: ToolId }) {
  switch (id) {
    case "heat":
      return (
        <>
          <RoundedBox args={[0.068, 0.02, 0.06]} radius={0.004} position={[0, 0.01, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
          </RoundedBox>
          <mesh position={[0, 0.0235, 0]} castShadow>
            <cylinderGeometry args={[0.026, 0.026, 0.007, 36]} />
            <meshStandardMaterial color="#e4572e" emissive="#c2300c" emissiveIntensity={0.7} roughness={0.6} />
          </mesh>
        </>
      );
    case "cool":
      return (
        <>
          <mesh position={[0, 0.02, 0]} castShadow>
            <cylinderGeometry args={[0.03, 0.025, 0.04, 36, 1, true]} />
            <meshStandardMaterial color="#3f86c9" side={THREE.DoubleSide} roughness={0.5} />
          </mesh>
          {[[-0.012, 0.004], [0.011, 0.008], [0.002, -0.012]].map(([x, z], i) => (
            <RoundedBox key={i} args={[0.019, 0.019, 0.019]} radius={0.003} position={[x, 0.034 + i * 0.002, z]} rotation={[0.3 * i, 0.6 * i, 0.2]}>
              <meshPhysicalMaterial color="#eaf6ff" roughness={0.15} clearcoat={0.6} />
            </RoundedBox>
          ))}
        </>
      );
    case "squeeze":
    case "release":
      return (
        <>
          <mesh position={[-0.008, 0.024, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.018, 0.018, 0.044, 32]} />
            <meshPhysicalMaterial color="#dcebf4" roughness={0.12} transparent opacity={0.55} />
          </mesh>
          <mesh position={[id === "squeeze" ? 0.002 : 0.012, 0.024, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.0165, 0.0165, 0.006, 32]} />
            <Steel color="#46525f" />
          </mesh>
          <mesh position={[0.024, 0.024, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.004, 0.004, id === "squeeze" ? 0.03 : 0.042, 16]} />
            <Steel />
          </mesh>
          <mesh position={[id === "squeeze" ? 0.038 : 0.046, 0.024, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.013, 0.013, 0.005, 24]} />
            <Steel color="#0a6ed1" />
          </mesh>
        </>
      );
    case "gas":
    case "vent":
      return (
        <>
          <mesh position={[0, 0.034, 0]} castShadow>
            <capsuleGeometry args={[0.017, 0.034, 10, 28]} />
            <Steel color={id === "gas" ? "#007a37" : "#a7b2bd"} />
          </mesh>
          <mesh position={[0, 0.075, 0]} castShadow>
            <cylinderGeometry args={[0.005, 0.007, 0.012, 18]} />
            <Steel />
          </mesh>
        </>
      );
    case "pin":
      return (
        <mesh position={[0, 0.026, 0]} rotation={[0, 0, 0.5]} castShadow>
          <capsuleGeometry args={[0.007, 0.036, 8, 18]} />
          <meshStandardMaterial color="#d32f2f" roughness={0.4} />
        </mesh>
      );
  }
}
function Tool({ id, x, small }: { id: ToolId; x: number; small: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <Shape id={id} />
      </group>
      <group position={[0, 0.012, 0.05]}>
        <Label text={TOOLS[id].sign} width={small ? 0.078 : 0.09} size={small ? 88 : 84} />
      </group>
      <mesh position={[0, 0.04, 0.01]}>
        <boxGeometry args={[small ? 0.084 : 0.1, 0.09, 0.1]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/** The bottle or the can on the bench, as it looks from outside. */
function Demo({ stage }: { stage: Exclude<Stage, { scene: "cylinder" }> }) {
  if (stage.scene === "bottle") {
    const r = 0.012 + (bottleVolume(stage.T) - 0.5) * 0.13;
    const hot = stage.T > 300;
    return (
      <group position={[-0.1, 0, FRONT_Z + 0.02]} scale={0.8}>
        <mesh position={[0, 0.017, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[0.052, 0.046, 0.034, 44]} />
          <meshPhysicalMaterial color={hot ? "#e9a184" : stage.T <= ICE_WATER ? "#9ccbf0" : "#dcebf4"} roughness={0.2} clearcoat={0.5} />
        </mesh>
        <mesh position={[0, 0.048, 0]} castShadow>
          <cylinderGeometry args={[0.02, 0.02, 0.066, 32]} />
          <meshPhysicalMaterial color="#e8f3f9" roughness={0.1} transparent opacity={0.6} />
        </mesh>
        <mesh position={[0, 0.089, 0]}>
          <cylinderGeometry args={[0.008, 0.017, 0.018, 28]} />
          <meshPhysicalMaterial color="#e8f3f9" roughness={0.1} transparent opacity={0.6} />
        </mesh>
        <mesh position={[0, 0.096 + r * 0.95, 0]} castShadow>
          <sphereGeometry args={[r, 32, 24]} />
          <meshPhysicalMaterial color="#e0517f" roughness={0.3} clearcoat={0.5} />
        </mesh>
      </group>
    );
  }
  return (
    <group position={[-0.1, 0, FRONT_Z + 0.02]} scale={0.8}>
      {stage.crushed ? (
        <>
          <mesh position={[0, 0.016, 0]} receiveShadow castShadow>
            <cylinderGeometry args={[0.056, 0.05, 0.032, 44]} />
            <meshPhysicalMaterial color="#9ccbf0" roughness={0.15} clearcoat={0.6} />
          </mesh>
          <mesh position={[0, 0.052, 0]} rotation={[0.1, 0.4, 0.22]} scale={[0.5, 1, 0.85]} castShadow>
            <cylinderGeometry args={[0.022, 0.024, 0.06, 7, 4]} />
            <meshStandardMaterial color="#c3ccd4" metalness={0.6} roughness={0.35} flatShading />
          </mesh>
        </>
      ) : (
        <mesh position={[0, 0.037, 0]} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 0.074, 36]} />
          <meshStandardMaterial color="#d5dde4" metalness={0.6} roughness={0.3} />
        </mesh>
      )}
    </group>
  );
}
