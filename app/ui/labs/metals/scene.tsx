"use client";

import { RoundedBox } from "@react-three/drei";
import { useState } from "react";
import * as THREE from "three";
import { FREE_HALOGENS, alone, elementOf, forHalogens, halogenColor, pairKey, solutionOf, type ElementId, type SolutionId } from "@/lib/labs/metals/chem";
import { displaysOf, elementsFor, onStage, solutionsFor, type Need, type Shown, type Stage, type StageAction } from "@/lib/labs/metals/stage";
import type { BenchApi } from "../guided/kit";
import { Carried } from "../shell/hologram/carried";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/layout";
import { HologramPad, padPlaces, padTop } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { BEAKER, CATCH_R, READOUTS_AT, SURFACE_AT, beakerLook, metalColor } from "./places";
import { MagnifiedSurface } from "./surface";

// The activity series lab at the hologram table: the real beaker and the
// real strips of metal stand on the pads, and the light shows the metal's
// surface magnified. Drag a strip into the light and it's in the beaker.

/** Whatever cards and parts the lab has: the redox lab is on this table too. */
export type MetalsApi = BenchApi<Stage, Need, unknown, string>;

const ON_SHOW: readonly ElementId[] = ["Mg", "Zn", "Cu", "Ag"];
/** The strips or bottles out on the table. */
export function itemsOut({ bench: { stage }, need, guided }: MetalsApi): readonly ElementId[] {
  if (guided) return need ? elementsFor(need) : stage.element ? [stage.element] : [];
  return forHalogens(stage.solution) ? FREE_HALOGENS : ON_SHOW;
}
/** The beakers out on the table. */
export const beakersOut = ({ bench: { stage }, need }: MetalsApi): readonly SolutionId[] => (need && solutionsFor(need).includes(stage.solution) ? solutionsFor(need) : [stage.solution]);
/** The strip or beaker to use next. */
export function nextThing({ bench: { stage, tried }, need }: MetalsApi): string | null {
  if (!need) return null;
  if (need.to === "dip") return need.element;
  const left = (s: SolutionId) => need.elements.filter((e) => !tried.includes(pairKey(e, s)));
  return left(stage.solution)[0] ?? need.solutions.find((s) => left(s).length) ?? null;
}

/** Every pad: the beakers in the middle, the strips either side. */
export function padsOut(api: MetalsApi): { id: ElementId | SolutionId; at: THREE.Vector3; beaker: boolean }[] {
  const items = itemsOut(api);
  const half = Math.ceil(items.length / 2);
  const ids = [...items.slice(0, half).map((id) => ({ id, beaker: false })), ...beakersOut(api).map((id) => ({ id, beaker: true })), ...items.slice(half).map((id) => ({ id, beaker: false }))];
  const places = padPlaces(ids.length);
  return ids.map((p, i) => ({ ...p, at: places[i] }));
}

/** `shown`: what the displays over the light say. */
export function MetalsScene({ api, act, on, shown }: { api: MetalsApi; act: (a: StageAction) => boolean; on: boolean; shown?: [Shown, Shown, Shown] }) {
  const { stage } = api.bench;
  const pads = padsOut(api);
  const key = `${stage.solution} ${stage.element}`;
  // How far the reaction is, for the beaker on its pad: it changes as the atoms do.
  const [now, setNow] = useState({ key, along: 0 });
  const along = now.key === key ? now.along : 0;
  const work = useWorkspace({
    at: SURFACE_AT,
    reach: CATCH_R,
    locked: true,
    change: (what) => {
      const pad = pads.find((p) => p.id === what);
      if (!pad || (pad.beaker && what === stage.solution)) return false;
      return act(pad.beaker ? { type: "beaker", id: what as SolutionId } : { type: "dip", id: what as ElementId });
    },
  });
  const [inIt, sees, free] = shown ?? displaysOf(stage, api.off);
  const metal = pads.find((p) => p.id === stage.element);
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <MagnifiedSurface key={key} stage={stage} start={metal ? padTop(metal.at) : null} onAlong={(a) => setNow({ key, along: a })} />
      <HologramSpace at={SURFACE_AT} reach={CATCH_R} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} shown={[{ ...inIt, w: 0.2 }, { ...sees, w: 0.28 }, { ...free, w: 0.17 }]} />
      </group>
      {pads.map(({ id, at, beaker }) => {
        const inUse = beaker ? id === stage.solution : id === stage.element;
        const thing = beaker ? <Beaker stage={inUse ? stage : onStage(id as SolutionId)} along={inUse ? along : 0} /> : elementOf(id as ElementId).kind === "halogen" ? <HalogenBottle id={id as ElementId} /> : <MetalStrip id={id as ElementId} />;
        return (
          <group key={`${id} ${at.x.toFixed(3)} ${inUse}`}>
            <HologramPad name={beaker ? solutionOf(id as SolutionId).formula : alone(id as ElementId)} pickId={id} what={id} at={at} color={inUse ? "#ffc24a" : "#59c8ff"} onHold={work.pad}>
              {thing}
            </HologramPad>
            {!(beaker && inUse) && (
              <Carried what={id} pad={at}>
                <group position={[0, -0.04, 0]}>{thing}</group>
              </Carried>
            )}
          </group>
        );
      })}
    </HologramTable>
  );
}

/** A real thing's own color, lit enough to tell in the dark room. */
const glows = (color: string) => ({ color, emissive: color, emissiveIntensity: 0.5, toneMapped: false });

/** The beaker as your eyes would see it, `along` (0 to 1) through the reaction. */
function Beaker({ stage, along }: { stage: Stage; along: number }) {
  const { liquid, strip, coat, bubbles } = beakerLook(stage, along);
  const { r, h } = BEAKER;
  return (
    <group>
      <mesh position={[0, 0.026, 0]}>
        <cylinderGeometry args={[r * 0.95, r * 0.95, 0.05, 40]} />
        <meshStandardMaterial {...glows(liquid)} transparent opacity={0.8} roughness={0.15} depthWrite={false} />
      </mesh>
      <mesh position={[0, h / 2, 0]} renderOrder={2}>
        <cylinderGeometry args={[r, r, h, 40, 1, true]} />
        <meshStandardMaterial color="#cfeeff" emissive="#7fd4ff" emissiveIntensity={0.25} transparent opacity={0.2} roughness={0.05} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, h, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[r, 0.0011, 8, 48]} />
        <meshBasicMaterial color="#cfeeff" />
      </mesh>
      {strip && (
        <group position={[0, 0.045, 0]} rotation={[0, 0, 0.14]}>
          <mesh>
            <boxGeometry args={[0.018, 0.084, 0.0016]} />
            <meshStandardMaterial {...glows(strip)} metalness={0.3} roughness={0.42} />
          </mesh>
          {coat && (
            <mesh position={[0, -0.017, 0]}>
              <boxGeometry args={[0.0195, 0.047, 0.003]} />
              <meshStandardMaterial {...glows(coat)} transparent opacity={0.35 + 0.65 * along} roughness={0.95} />
            </mesh>
          )}
        </group>
      )}
      {bubbles &&
        BUBBLES.map(([x, y, z, size], i) => (
          <mesh key={i} position={[x, y, z]}>
            <sphereGeometry args={[size, 10, 8]} />
            <meshBasicMaterial color="#e6f8ff" />
          </mesh>
        ))}
    </group>
  );
}
const BUBBLES = [[-0.014, 0.016, 0.01, 0.0018], [-0.011, 0.034, 0.012, 0.0022], [0.013, 0.022, 0.012, 0.002], [0.014, 0.04, 0.01, 0.0018], [-0.016, 0.046, 0.008, 0.0022], [0.009, 0.049, 0.014, 0.0024], [0.017, 0.012, 0.01, 0.0016]];

/** A strip of the metal, standing on its pad. */
function MetalStrip({ id }: { id: ElementId }) {
  const color = metalColor(id);
  return (
    <group rotation={[0, 0.45, 0]}>
      <RoundedBox args={[0.036, 0.01, 0.026]} radius={0.003} position={[0, 0.005, 0]}>
        <meshStandardMaterial color="#46525f" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0.048, 0]}>
        <boxGeometry args={[0.024, 0.08, 0.002]} />
        <meshStandardMaterial {...glows(color)} metalness={0.3} roughness={0.38} />
      </mesh>
    </group>
  );
}

const outline = [[0.0205, 0], [0.0215, 0.003], [0.0215, 0.044], [0.018, 0.051], [0.0105, 0.056], [0.0105, 0.061], [0, 0.061]].map(([x, y]) => new THREE.Vector2(x, y));
/** A halogen dissolved in water, in a dropper bottle. */
function HalogenBottle({ id }: { id: ElementId }) {
  const color = halogenColor(id);
  return (
    <group>
      <mesh>
        <latheGeometry args={[outline, 40]} />
        <meshStandardMaterial {...glows(color)} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.066, 0]}>
        <cylinderGeometry args={[0.0115, 0.0125, 0.012, 28]} />
        <meshStandardMaterial color="#28323d" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.082, 0]}>
        <capsuleGeometry args={[0.0062, 0.014, 8, 20]} />
        <meshStandardMaterial color="#39434e" roughness={0.75} />
      </mesh>
    </group>
  );
}
