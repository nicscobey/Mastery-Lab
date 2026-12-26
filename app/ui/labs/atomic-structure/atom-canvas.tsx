"use client";

import { Suspense, useCallback } from "react";
import type * as THREE from "three";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import type { Orbit, OrbitLimits } from "../shell/camera-rig";
import { HOLOGRAM_LIMITS, TABLE_VIEW, hologramGoal, type HologramView } from "../shell/hologram/camera";
import { HologramHands } from "../shell/hologram/hologram-hands";
import { PAD_R, padTop } from "../shell/hologram/pad";
import { HOLOGRAM_PLACE } from "../shell/hologram/room";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { AtomBuilder, type Change, type Off } from "./builder";
import { ATOM_AT, NUCLEON_R, PADS } from "./places";

// Atomic structure on the shared lab stage (app/ui/labs/shell/stage/stage.tsx),
// at the hologram table: the room, the camera and Salty are every lab's. This
// file brings the atom.

export type AtomView = "overview" | "builder";

export const SALTY_TARGETS: Record<string, THREE.Vector3> = {
  builder: ATOM_AT,
  protons: padTop(PADS.p),
  neutrons: padTop(PADS.n),
  electrons: padTop(PADS.e),
};

const CLOSE_UP: Record<AtomView, HologramView> = { overview: "table", builder: "close" };
export const ORBIT_LIMITS: Record<AtomView, OrbitLimits> = { overview: HOLOGRAM_LIMITS.table, builder: HOLOGRAM_LIMITS.close };

export function AtomCanvas(props: {
  bench: Bench;
  view: AtomView;
  cloud: boolean;
  gold: boolean;
  off: Off;
  /** The table is switched on. */
  on: boolean;
  /** Look and turn, but take nothing out. */
  locked: boolean;
  change: Change;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  /** The pad to use next (guided). */
  mark: "p" | "n" | "e" | null;
  /** How much of the right side the card takes, px (cards.tsx). */
  card: number;
}) {
  const { view, mark, card } = props;
  const goal = useCallback(() => hologramGoal(CLOSE_UP[view], card), [view, card]);
  return (
    <LabStage
      quality={props.quality}
      place={HOLOGRAM_PLACE}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: TABLE_VIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
      afterCamera={
        <Suspense fallback={null}>
          <HologramHands resting={view === "overview"} piece={NUCLEON_R} loose />
        </Suspense>
      }
    >
      <AtomBuilder bench={props.bench} cloud={props.cloud} gold={props.gold} off={props.off} on={props.on} locked={props.locked} change={props.change} />
      {mark && <PointerArrow at={PADS[mark].clone().setY(0.099)} size={1} />}
      {mark && <PulseRing at={PADS[mark].clone().setY(0.023)} radius={PAD_R + 0.008} />}
    </LabStage>
  );
}
