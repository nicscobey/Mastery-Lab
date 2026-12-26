"use client";

import { RoundedBox } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { pairKey, pairOf, solutionColor, solutionOf, SIX, type SolutionId } from "@/lib/labs/ions/chem";
import { bottlesFor, displaysOf, type Need, type Stage } from "@/lib/labs/ions/stage";
import type { Card, PartId } from "@/lib/labs/ions/steps";
import type { BenchApi } from "../guided/kit";
import { FRONT_Z } from "../guided/places";
import { Label, Switch, Viewer } from "../guided/viewer";
import { usePick } from "../shell/pick";
import { PLATE, PLATE_AT, SWITCH_AT, bottleX } from "./places";
import { CLEAR, MagnifiedDrop, WellPicture, wellLook } from "./window";

// The ionic equations bench: the viewer with a magnified drop in it, and in
// front either the water switch (one crystal) or a spot plate with dropper
// bottles beside it (two solutions).

export type IonsApi = BenchApi<Stage, Need, Card, PartId>;

/** The bottles out on the bench. */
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
export function wellsOf({ bench: { stage, tried } }: IonsApi): (readonly SolutionId[])[] {
  if (stage.kind !== "well") return [];
  const now = stage.drops.length === 2 ? pairKey(stage.drops[0], stage.drops[1]) : null;
  return [...tried.filter((p) => p !== now).slice(-5).map(pairOf), stage.drops];
}

export function IonsScene({ api }: { api: IonsApi }) {
  const { stage } = api.bench;
  const bottles = bottlesOut(api);
  const wet = stage.kind === "well" ? stage.drops.length > 0 : stage.dissolved;
  return (
    <>
      <Viewer shown={displaysOf(stage, api.off)} back={wet ? "#5d8fbe" : "#8b98a6"}>
        <group position={[0, 0.243, 0.004]}>
          <MagnifiedDrop stage={stage} partner={partnerOf(api)} />
          {stage.kind === "well" && <WellPicture drops={stage.drops} />}
        </group>
      </Viewer>
      {stage.kind === "crystal" ? (
        <Switch label="add water" on={stage.dissolved} at={SWITCH_AT} />
      ) : (
        <>
          <SpotPlate wells={wellsOf(api)} />
          {bottles.map((id, i) => (
            <DropperBottle key={id} id={id} x={bottleX(i, bottles.length)} />
          ))}
        </>
      )}
    </>
  );
}

/** A white tile with six wells, filled from the back left. */
function SpotPlate({ wells }: { wells: (readonly SolutionId[])[] }) {
  return (
    <group position={PLATE_AT}>
      <RoundedBox args={[PLATE.w, PLATE.h, PLATE.d]} radius={0.004} position={[0, PLATE.h / 2, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#fafbfb" roughness={0.25} clearcoat={0.6} />
      </RoundedBox>
      {Array.from({ length: 6 }, (_, i) => {
        const { color, cloudy } = wellLook(wells[i] ?? []);
        const now = i === wells.length - 1;
        return (
          <group key={i} position={[((i % 3) - 1) * 0.044, PLATE.h + 0.0006, (Math.floor(i / 3) - 0.5) * 0.044]} rotation={[-Math.PI / 2, 0, 0]}>
            <mesh>
              <ringGeometry args={[PLATE.well, PLATE.well + 0.002, 40]} />
              <meshStandardMaterial color={now ? "#0a6ed1" : "#c3cad1"} roughness={0.5} />
            </mesh>
            <mesh>
              <circleGeometry args={[PLATE.well, 40]} />
              <meshStandardMaterial color="#dfe3e6" roughness={0.4} />
            </mesh>
            {color && (
              <mesh position={[0, 0, 0.0004]}>
                <circleGeometry args={[PLATE.well * 0.94, 40]} />
                <meshPhysicalMaterial color={color} roughness={cloudy ? 0.6 : 0.08} clearcoat={0.4} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

const outline = [[0.0215, 0], [0.0225, 0.003], [0.0225, 0.044], [0.019, 0.051], [0.0105, 0.056], [0.0105, 0.061], [0, 0.061]].map(([x, y]) => new THREE.Vector2(x, y));
function DropperBottle({ id, x }: { id: SolutionId; x: number }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const c = solutionOf(id);
  const liquid = useMemo(() => solutionColor(c) ?? CLEAR, [c]);
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <mesh castShadow>
          <latheGeometry args={[outline, 40]} />
          <meshPhysicalMaterial color={liquid} roughness={0.2} clearcoat={0.7} />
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
        <Label text={c.formula} width={0.062} size={c.formula.length > 7 ? 104 : 124} />
      </group>
      {/* A generous, invisible hit area. */}
      <mesh position={[0, 0.045, 0.01]}>
        <boxGeometry args={[0.062, 0.1, 0.09]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
