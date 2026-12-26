"use client";

import { useCallback } from "react";
import type { Orbit } from "../shell/camera-rig";
import { HOLOGRAM_LIMITS, TABLE_VIEW, hologramGoal } from "../shell/hologram/camera";
import { PAD_R } from "../shell/hologram/pad";
import { HOLOGRAM_PLACE } from "../shell/hologram/room";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import type { Target, View } from "./kit";
import { MODEL_AT } from "./places";

// A guided lab at the hologram table (docs/labs/hologram-table.md): the same
// room, table, camera and Salty in every lab. The lab's Scene, as children,
// is the table with its own things on it.

/** What a card takes of the right side, px (cards.tsx). */
const CARD = 400;
const VIEWS = { overview: "table", viewer: "close", computer: "table" } as const;
export const hologramLimits = (view: View) => HOLOGRAM_LIMITS[VIEWS[view]];

export function HologramCanvas(props: {
  children: React.ReactNode;
  view: View;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  targets: Record<string, Target>;
  /** The thing to use next (guided). */
  mark: string | null;
}) {
  const { view, mark, targets } = props;
  // Its displays, or its outermost pad.
  const half = Math.max(0.33, ...Object.values(targets).map((t) => t.at.x + 0.07));
  const goal = useCallback(() => hologramGoal(VIEWS[view], CARD, half), [view, half]);
  const at = mark ? targets[mark] : null;
  const places = Object.fromEntries(Object.entries(targets).map(([id, t]) => [id, t.at]));
  return (
    <LabStage
      quality={props.quality}
      place={HOLOGRAM_PLACE}
      camera={{ view, limits: hologramLimits(view), goal, start: TABLE_VIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: { ...places, viewer: MODEL_AT } }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      {props.children}
      {at && <PointerArrow at={at.at.clone().setY(at.top ?? 0.099)} size={1} />}
      {at && <PulseRing at={at.at.clone().setY(0.023)} radius={at.ring ?? PAD_R + 0.008} />}
    </LabStage>
  );
}
