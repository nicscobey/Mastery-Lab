"use client";

import { RoundedBox } from "@react-three/drei";
import type * as THREE from "three";
import { mix, pairKey, pairOf, solidColor, solutionColor, solutionOf, SIX, type SolutionId } from "@/lib/labs/ions/chem";
import { bottlesFor, displaysOf, type Need, type Stage, type StageAction } from "@/lib/labs/ions/stage";
import type { Card, PartId } from "@/lib/labs/ions/steps";
import type { BenchApi } from "../guided/kit";
import { DropperBottle, READOUTS_AT, TANK_AT, TANK_REACH, glows } from "../guided/things";
import { Carried } from "../shell/hologram/carried";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/layout";
import { HologramPad, padPlaces } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { MagnifiedDrop } from "./drop";
import { CLEAR, PLATE } from "./places";

// The ionic equations lab at the hologram table: the real spot plate and
// dropper bottles (or a crystal and some water) stand on the pads, and the
// light shows what's in the well, magnified down to its ions. Drag a bottle
// into the light and it adds two drops.

export type IonsApi = BenchApi<Stage, Need, Card, PartId>;

/** The bottles out on the table. */
export function bottlesOut({ bench: { stage }, need, guided }: IonsApi): readonly SolutionId[] {
  if (stage.kind !== "well") return [];
  if (!guided) return SIX;
  return need ? bottlesFor(need) : stage.drops;
}
/** What goes in the well next, if it's known. */
function partnerOf({ bench: { stage }, need }: IonsApi): SolutionId | null {
  if (stage.kind !== "well" || stage.drops.length !== 1 || need?.to !== "mix") return null;
  return need.pair.find((id) => id !== stage.drops[0]) ?? null;
}
/** What's in each well: the last pairs tested, then the one being filled. */
function wellsOf({ bench: { stage, tried } }: IonsApi): (readonly SolutionId[])[] {
  if (stage.kind !== "well") return [];
  const now = stage.drops.length === 2 ? pairKey(stage.drops[0], stage.drops[1]) : null;
  return [...tried.filter((p) => p !== now).slice(-5).map(pairOf), stage.drops];
}

/** Every pad: the spot plate in the middle with the bottles round it, or a crystal and the water. */
export function padsOut(api: IonsApi): { id: SolutionId | "plate" | "crystal" | "switch"; at: THREE.Vector3 }[] {
  const bottles = bottlesOut(api);
  const half = Math.ceil(bottles.length / 2);
  const ids = api.bench.stage.kind === "crystal" ? (["crystal", "switch"] as const) : [...bottles.slice(0, half), "plate" as const, ...bottles.slice(half)];
  const places = padPlaces(ids.length);
  return ids.map((id, i) => ({ id, at: places[i] }));
}

export function IonsScene({ api, act, on }: { api: IonsApi; act: (a: StageAction) => boolean; on: boolean }) {
  const { stage } = api.bench;
  const work = useWorkspace({
    at: TANK_AT,
    reach: TANK_REACH,
    locked: true,
    change: (what) => (what === "plate" || what === "crystal" ? false : act(what === "switch" ? { type: "dissolve" } : { type: "drop", id: what as SolutionId })),
  });
  const [inIt, sees, solid] = displaysOf(stage, api.off);
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <MagnifiedDrop stage={stage} partner={partnerOf(api)} />
      <HologramSpace at={TANK_AT} reach={TANK_REACH} work={work} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} shown={[{ ...inIt, w: 0.22 }, { ...sees, w: 0.27 }, { ...solid, w: 0.16 }]} />
      </group>
      {padsOut(api).map(({ id, at }) => {
        const inUse = id === "plate" || id === "crystal" || (stage.kind === "well" && stage.drops.includes(id as SolutionId));
        const name = id === "plate" ? "spot plate" : id === "crystal" ? (stage.kind === "crystal" ? solutionOf(stage.id).formula : "") : id === "switch" ? "water" : solutionOf(id).formula;
        const thing =
          id === "plate" ? (
            <SpotPlate wells={wellsOf(api)} />
          ) : id === "crystal" ? (
            <Crystals color={stage.kind === "crystal" ? (solutionColor(solutionOf(stage.id)) ?? "#f4f7fa") : "#f4f7fa"} dissolved={stage.kind === "crystal" && stage.dissolved} />
          ) : id === "switch" ? (
            <Water />
          ) : (
            <DropperBottle color={solutionColor(solutionOf(id)) ?? CLEAR} />
          );
        return (
          <group key={`${name} ${at.x.toFixed(3)} ${inUse}`}>
            <HologramPad name={name} pickId={id} what={id} at={at} color={inUse ? "#ffc24a" : "#59c8ff"} onHold={work.pad}>
              {thing}
            </HologramPad>
            {id !== "plate" && id !== "crystal" && (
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

/** What a well holding these looks like from above. */
function wellLook(drops: readonly SolutionId[]): { color: string | null; cloudy: boolean } {
  if (!drops.length) return { color: null, cloudy: false };
  const m = drops.length === 2 ? mix(drops[0], drops[1]) : null;
  if (m?.solid) return { color: solidColor(m.solid).hex, cloudy: true };
  return { color: drops.map((d) => solutionColor(solutionOf(d))).find(Boolean) ?? CLEAR, cloudy: false };
}
const FLECKS = [[-0.4, 0.3], [0.1, 0.5], [0.45, 0.1], [-0.15, -0.05], [0.25, -0.4], [-0.5, -0.3], [0.55, -0.25]];
/** A tile with six wells, filled from the back left, as your eyes would see it. Dark, so a white solid shows. */
function SpotPlate({ wells }: { wells: (readonly SolutionId[])[] }) {
  return (
    <group rotation={[0.3, 0, 0]} position={[0, 0.012, 0]}>
      <RoundedBox args={[PLATE.w, PLATE.h, PLATE.d]} radius={0.004} position={[0, PLATE.h / 2, 0]}>
        <meshStandardMaterial {...glows("#46586a")} roughness={0.3} />
      </RoundedBox>
      {Array.from({ length: 6 }, (_, i) => {
        const { color, cloudy } = wellLook(wells[i] ?? []);
        const now = i === wells.length - 1;
        return (
          <group key={i} position={[((i % 3) - 1) * PLATE.apart, PLATE.h + 0.0006, (Math.floor(i / 3) - 0.5) * PLATE.apart]} rotation={[-Math.PI / 2, 0, 0]}>
            <mesh>
              <ringGeometry args={[PLATE.well, PLATE.well + 0.002, 40]} />
              <meshBasicMaterial color={now ? "#ffc24a" : "#8fa6b8"} toneMapped={false} />
            </mesh>
            <mesh>
              <circleGeometry args={[PLATE.well, 40]} />
              <meshBasicMaterial color={color ? (cloudy ? color : `#${mixed(color)}`) : "#1b2733"} toneMapped={false} />
            </mesh>
            {cloudy &&
              FLECKS.map(([x, y], k) => (
                <mesh key={k} position={[x * PLATE.well, y * PLATE.well, 0.0004]}>
                  <circleGeometry args={[PLATE.well * (0.15 + (k % 3) * 0.06), 14]} />
                  <meshBasicMaterial color="#33261a" transparent opacity={0.22} toneMapped={false} />
                </mesh>
              ))}
          </group>
        );
      })}
    </group>
  );
}
/** A clear solution over the dark tile: its color, but dim. */
function mixed(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const over = [0x1b, 0x27, 0x33];
  return [16, 8, 0].map((shift, i) => Math.round((((n >> shift) & 255) * 0.55 + over[i] * 0.45)).toString(16).padStart(2, "0")).join("");
}

const GRAINS = [[0, 0.007, 0, 0.3, 0.014], [0.014, 0.0055, 0.006, 0.9, 0.011], [-0.014, 0.006, 0.004, 0.6, 0.012], [0.003, 0.005, 0.015, 1.3, 0.01], [-0.005, 0.0055, -0.014, 0.2, 0.011], [0.004, 0.018, 0.003, 0.8, 0.011]];
/** A few crystals of it, or (dissolved) the clear solution in a dish. */
function Crystals({ color, dissolved }: { color: string; dissolved: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.004, 0]}>
        <cylinderGeometry args={[0.034, 0.03, 0.008, 40, 1, true]} />
        <meshBasicMaterial color="#9fd8f0" transparent opacity={0.35} toneMapped={false} />
      </mesh>
      {dissolved ? (
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.032, 40]} />
          <meshBasicMaterial color={color === "#f4f7fa" ? "#9fcbe0" : color} transparent opacity={0.6} toneMapped={false} />
        </mesh>
      ) : (
        GRAINS.map(([x, y, z, turn, size], i) => (
          <mesh key={i} position={[x, y, z]} rotation={[0, turn, 0]}>
            <boxGeometry args={[size, size, size]} />
            <meshStandardMaterial {...glows(color)} emissiveIntensity={0.35} roughness={0.2} />
          </mesh>
        ))
      )}
    </group>
  );
}

/** A little beaker of water. */
function Water() {
  return (
    <group>
      <mesh position={[0, 0.024, 0]}>
        <cylinderGeometry args={[0.028, 0.028, 0.046, 40]} />
        <meshStandardMaterial {...glows("#8fcfee")} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.066, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.03, 0.0011, 8, 48]} />
        <meshBasicMaterial color="#cfeeff" />
      </mesh>
      <mesh position={[0, 0.033, 0]} renderOrder={2}>
        <cylinderGeometry args={[0.03, 0.03, 0.066, 40, 1, true]} />
        <meshBasicMaterial color="#cfeeff" transparent opacity={0.16} depthWrite={false} side={2} />
      </mesh>
    </group>
  );
}
