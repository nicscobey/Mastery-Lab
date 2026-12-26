"use client";

import { useCallback } from "react";
import * as THREE from "three";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { PAD_R, padTop } from "../shell/hologram/pad";
import { HOLOGRAM_PLACE } from "../shell/hologram/room";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { AtomBuilder, type Change, type Off } from "./builder";
import { ATOM_AT, PADS } from "./places";

// Atomic structure on the shared lab stage (app/ui/labs/shell/stage/stage.tsx),
// at the hologram table: the camera and Salty are every lab's. This file
// brings the atom, and where the camera goes for each view.

export type AtomView = "overview" | "builder";

export const SALTY_TARGETS: Record<string, THREE.Vector3> = {
  builder: ATOM_AT,
  protons: padTop(PADS.p),
  neutrons: padTop(PADS.n),
  electrons: padTop(PADS.e),
};

const OVERVIEW = { pos: new THREE.Vector3(0, 0.98, 2.02), target: new THREE.Vector3(0, 0.17, 0) };
const CLOSE = { pos: new THREE.Vector3(0, 0.76, 1.64), target: new THREE.Vector3(0, 0.215, 0) };
/** How far down a phone's screen the pads' names come, by themselves. */
const PADS_AT = 0.675;
/** Where the buttons and Salty's bubble start on a phone: they grow with what he says, and the table moves up out of their way. */
const dock = { top: Infinity, frame: 0 };
function dockTop() {
  if (dock.frame++ % 12 === 0) {
    const tops = [...document.querySelectorAll('[data-testid="live-controls"], [data-testid="bottom-dock"] [data-lab-overlay]')].map((e) => e.getBoundingClientRect().top).filter((y) => y > 0);
    dock.top = tops.length ? Math.min(...tops) : Infinity;
  }
  return dock.top;
}
const FOCUS_RANGE: Record<AtomView, number> = { overview: 4, builder: 2.4 };
export const ORBIT_LIMITS: Record<AtomView, OrbitLimits> = {
  overview: { yaw: 1.1, pitchMin: -0.22, pitchMax: 0.5, zoomMin: 0.55, zoomMax: 1.35 },
  builder: { yaw: 0.9, pitchMin: -0.25, pitchMax: 0.5, zoomMin: 0.6, zoomMax: 1.4 },
};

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
  const goal = useCallback((): CameraGoal => {
    const v = view === "builder" ? CLOSE : OVERVIEW;
    const target = v.target.clone();
    const pos = v.pos.clone();
    if (typeof window !== "undefined") {
      const { innerWidth: w, innerHeight: h } = window;
      // A narrow screen (a phone) steps back, so the whole atom stays in view, and higher up, clear of the buttons.
      const narrow = Math.min(1.6, Math.max(1, 0.95 / (w / h)));
      pos.sub(target).multiplyScalar(narrow).add(target);
      if (w < 640) {
        const perMeter = h / 2 / Math.tan(THREE.MathUtils.degToRad(16)) / pos.distanceTo(PADS.n);
        const up = 0.075 + Math.min(0.2, Math.max(0, PADS_AT * h - dockTop()) / perMeter);
        pos.y -= up;
        target.y -= up;
      } else {
        // A small laptop or tablet: over to the left, so the card on the right doesn't cover the displays.
        const perMeter = h / 2 / Math.tan(THREE.MathUtils.degToRad(16)) / pos.distanceTo(ATOM_AT);
        const over = Math.min(0.42, Math.max(0, w / 2 + 0.3 * perMeter - (w - card)) / perMeter);
        pos.x += over;
        target.x += over;
        // A short window: the table a little higher, so the pads' names stay clear of the buttons.
        const up = (Math.max(0, 760 - h) * 0.35) / perMeter;
        pos.y -= up;
        target.y -= up;
      }
    }
    return { pos, target, focusRange: FOCUS_RANGE[view] };
  }, [view, card]);
  return (
    <LabStage
      quality={props.quality}
      place={HOLOGRAM_PLACE}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: SALTY_TARGETS }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      <AtomBuilder bench={props.bench} cloud={props.cloud} gold={props.gold} off={props.off} on={props.on} locked={props.locked} change={props.change} />
      {mark && <PointerArrow at={PADS[mark].clone().setY(0.099)} size={1} />}
      {mark && <PulseRing at={PADS[mark].clone().setY(0.023)} radius={PAD_R + 0.008} />}
    </LabStage>
  );
}
