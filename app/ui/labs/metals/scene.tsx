"use client";

import { RoundedBox } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { FREE_HALOGENS, alone, elementOf, forHalogens, halogenColor, pairKey, solutionOf, type ElementId, type SolutionId } from "@/lib/labs/metals/chem";
import { displaysOf, elementsFor, onStage, solutionsFor, type Need, type Shown, type Stage } from "@/lib/labs/metals/stage";
import type { BenchApi } from "../guided/kit";
import { FRONT_Z } from "../guided/places";
import { Label, Viewer } from "../guided/viewer";
import { usePick } from "../shell/pick";
import { labelTexture } from "../shell/stage/textures";
import { BEAKER, beakerLook, beakerX, itemX, metalColor } from "./places";
import { MagnifiedSurface } from "./window";

// The activity series bench: the viewer with a magnified metal surface in it,
// and in front a beaker or two, with metal strips (or halogens) beside them.

/** Whatever cards and parts the lab has: the redox lab is on this bench too. */
export type MetalsApi = BenchApi<Stage, Need, unknown, string>;

const ON_SHOW: readonly ElementId[] = ["Mg", "Al", "Zn", "Ni", "Cu", "Ag"];
/** The strips or bottles out on the bench. */
export function itemsOut({ bench: { stage }, need, guided }: MetalsApi): readonly ElementId[] {
  if (guided) return need ? elementsFor(need) : stage.element ? [stage.element] : [];
  return forHalogens(stage.solution) ? FREE_HALOGENS : ON_SHOW;
}
/** The beakers out on the bench. */
export const beakersOut = ({ bench: { stage }, need }: MetalsApi): readonly SolutionId[] => (need && solutionsFor(need).includes(stage.solution) ? solutionsFor(need) : [stage.solution]);
/** The strip or beaker to use next. */
export function nextThing({ bench: { stage, tried }, need }: MetalsApi): string | null {
  if (!need) return null;
  if (need.to === "dip") return need.element;
  const left = (s: SolutionId) => need.elements.filter((e) => !tried.includes(pairKey(e, s)));
  return left(stage.solution)[0] ?? need.solutions.find((s) => left(s).length) ?? null;
}

/** `shown`: what the displays under the window say. */
export function MetalsScene({ api, shown }: { api: MetalsApi; shown?: [Shown, Shown, Shown] }) {
  const { stage } = api.bench;
  const items = itemsOut(api);
  const beakers = beakersOut(api);
  return (
    <>
      <Viewer shown={shown ?? displaysOf(stage, api.off)} back="#5d8fbe">
        <group position={[0, 0.243, 0.004]}>
          <MagnifiedSurface stage={stage} />
        </group>
      </Viewer>
      {beakers.map((id, i) => (
        <Beaker key={id} stage={id === stage.solution ? stage : onStage(id)} x={beakerX(i, beakers.length)} now={beakers.length > 1 && id === stage.solution} />
      ))}
      {items.map((id, i) => {
        const x = itemX(i, items.length, beakers.length);
        return elementOf(id).kind === "halogen" ? <HalogenBottle key={id} id={id} x={x} /> : <MetalStrip key={id} id={id} x={x} />;
      })}
    </>
  );
}

function Beaker({ stage, x, now }: { stage: Stage; x: number; now: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(stage.solution, ref);
  const { liquid, strip, coat } = beakerLook(stage, 1);
  const { r, h } = BEAKER;
  const { formula } = solutionOf(stage.solution);
  return (
    <group position={[x, 0, FRONT_Z - 0.012]} {...pick}>
      <group ref={ref}>
        <mesh position={[0, 0.026, 0]} castShadow>
          <cylinderGeometry args={[r * 0.95, r * 0.95, 0.05, 40]} />
          <meshPhysicalMaterial color={liquid} transparent opacity={0.72} roughness={0.12} clearcoat={0.5} depthWrite={false} />
        </mesh>
        <mesh position={[0, h / 2, 0]} renderOrder={2}>
          <cylinderGeometry args={[r, r, h, 40, 1, true]} />
          <meshPhysicalMaterial color="#f2f8fc" transparent opacity={0.28} roughness={0.05} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        <mesh position={[0, h, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r, 0.0011, 8, 48]} />
          <meshStandardMaterial color="#c9d6df" roughness={0.2} />
        </mesh>
        {strip && (
          <group position={[0, 0.045, 0]} rotation={[0, 0, 0.14]}>
            <mesh castShadow>
              <boxGeometry args={[0.018, 0.084, 0.0016]} />
              <meshStandardMaterial color={strip} metalness={0.45} roughness={0.42} />
            </mesh>
            {coat && (
              <mesh position={[0, -0.017, 0]}>
                <boxGeometry args={[0.0195, 0.047, 0.003]} />
                <meshStandardMaterial color={coat} roughness={0.95} />
              </mesh>
            )}
          </group>
        )}
      </group>
      {now && (
        <mesh position={[0, 0.0012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[r + 0.003, r + 0.0065, 48]} />
          <meshBasicMaterial color="#0a6ed1" toneMapped={false} />
        </mesh>
      )}
      <group position={[0, 0.012, 0.047]}>
        <Label text={formula} width={0.076} size={formula.length > 7 ? 100 : 118} />
      </group>
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.08, 0.1, 0.09]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/** A nearly square sign, so one or two letters can be large. */
function SymbolLabel({ text }: { text: string }) {
  const sign = useMemo(() => labelTexture([{ text, size: 132, weight: 700, color: "#003260" }], { width: 256, height: 144 }), [text]);
  useEffect(() => () => sign.dispose(), [sign]);
  return (
    <group rotation={[-0.75, 0, 0]}>
      <mesh castShadow>
        <boxGeometry args={[0.05, 0.029, 0.003]} />
        <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0, 0.0017]}>
        <planeGeometry args={[0.048, 0.027]} />
        <meshBasicMaterial map={sign} />
      </mesh>
    </group>
  );
}

function MetalStrip({ id, x }: { id: ElementId; x: number }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <RoundedBox args={[0.036, 0.014, 0.026]} radius={0.003} position={[0, 0.007, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#46525f" roughness={0.6} />
        </RoundedBox>
        <mesh position={[0, 0.05, 0]} castShadow>
          <boxGeometry args={[0.02, 0.078, 0.0018]} />
          <meshStandardMaterial color={metalColor(id)} metalness={0.45} roughness={0.38} />
        </mesh>
      </group>
      <group position={[0, 0.012, 0.03]}>
        <SymbolLabel text={elementOf(id).symbol} />
      </group>
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.06, 0.1, 0.08]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

const outline = [[0.0205, 0], [0.0215, 0.003], [0.0215, 0.044], [0.018, 0.051], [0.0105, 0.056], [0.0105, 0.061], [0, 0.061]].map(([x, y]) => new THREE.Vector2(x, y));
/** A halogen dissolved in water, in a dropper bottle. */
function HalogenBottle({ id, x }: { id: ElementId; x: number }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <mesh castShadow>
          <latheGeometry args={[outline, 40]} />
          <meshPhysicalMaterial color={halogenColor(id)} roughness={0.2} clearcoat={0.7} />
        </mesh>
        <mesh position={[0, 0.066, 0]} castShadow>
          <cylinderGeometry args={[0.0115, 0.0125, 0.012, 28]} />
          <meshStandardMaterial color="#28323d" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.082, 0]} castShadow>
          <capsuleGeometry args={[0.0062, 0.014, 8, 20]} />
          <meshStandardMaterial color="#39434e" roughness={0.75} />
        </mesh>
      </group>
      <group position={[0, 0.012, 0.037]}>
        <SymbolLabel text={alone(id)} />
      </group>
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.06, 0.1, 0.09]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
