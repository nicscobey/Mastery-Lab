"use client";

import { useCallback } from "react";
import * as THREE from "three";
import type { CameraGoal, Orbit, OrbitLimits } from "../shell/camera-rig";
import { LabMonitor, SCREEN_AT, monitorView, type ScreenTable } from "../shell/monitor";
import { RadioProp } from "../shell/radio/radio-prop";
import type { SaltyCue } from "../shell/salty/salty-on-stage";
import { PointerArrow, PulseRing } from "../shell/stage/pointer-arrow";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import type { PhoneView, Target, View } from "./kit";
import { MODEL_AT, VIEWER } from "./layout";

// A guided lab on the shared lab stage (app/ui/labs/shell/stage/stage.tsx):
// the same room, light, camera, Salty and radio as titration, and where the
// camera goes for each view. The lab's own bench comes in as children.

const OVERVIEW = { pos: new THREE.Vector3(0.05, 0.6, 1.62), target: new THREE.Vector3(0.05, 0.19, -0.06) };
const CLOSE = { pos: new THREE.Vector3(VIEWER.x + 0.07, 0.37, 1.08), target: new THREE.Vector3(VIEWER.x + 0.07, 0.205, -0.06) };
const FOCUS_RANGE: Record<View, number> = { overview: 3.5, viewer: 1.6, computer: 0.6 };
export const ORBIT_LIMITS: Record<View, OrbitLimits> = {
  overview: { yaw: 1.3, pitchMin: -0.2, pitchMax: 0.55, zoomMin: 0.55, zoomMax: 1.25 },
  viewer: { yaw: 0.7, pitchMin: -0.2, pitchMax: 0.4, zoomMin: 0.6, zoomMax: 1.4 },
  computer: { yaw: 0.35, pitchMin: -0.15, pitchMax: 0.15, zoomMin: 0.8, zoomMax: 1.4 },
};

export function GuidedCanvas(props: {
  children: React.ReactNode;
  view: View;
  quality: Quality;
  onDecline: () => void;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onReady: () => void;
  orbit: React.RefObject<Orbit>;
  salty: SaltyCue | null;
  targets: Record<string, Target>;
  radio: { channel: string; on: boolean };
  /** The thing to use next (guided). */
  mark: string | null;
  table: ScreenTable;
  /** The computer's page, when the student is looking at it. */
  screen: React.ReactNode;
  /** On a phone, the viewer in the top half, clear of the buttons. */
  phone?: PhoneView;
}) {
  const { view, mark, targets, phone } = props;
  const goal = useCallback((): CameraGoal => {
    const v = view === "computer" ? monitorView() : view === "viewer" ? CLOSE : OVERVIEW;
    // A narrow screen (a phone) steps back, so the whole viewer stays in view.
    const narrow = typeof window === "undefined" || view === "computer" ? 1 : Math.max(1, 1.1 / (window.innerWidth / window.innerHeight));
    const target = v.target.clone();
    if (narrow > 1.3) target.x = VIEWER.x;
    const pos = v.pos.clone().sub(v.target).multiplyScalar(Math.min(narrow, 2)).add(target);
    if (phone && narrow > 1.3 && view !== "computer") {
      pos.sub(target).multiplyScalar(phone.closer * (view === "viewer" ? 1.4 : 1)).add(target);
      pos.y -= phone.up;
      target.y -= phone.up;
    }
    return { pos, target, focusRange: FOCUS_RANGE[view] };
  }, [view, phone]);
  const at = mark ? targets[mark] : null;
  const places = Object.fromEntries(Object.entries(targets).map(([id, t]) => [id, t.at]));
  return (
    <LabStage
      quality={props.quality}
      camera={{ view, limits: ORBIT_LIMITS[view], goal, start: OVERVIEW, orbit: props.orbit }}
      salty={props.salty && { cue: props.salty, targets: { ...places, viewer: MODEL_AT, computer: SCREEN_AT } }}
      onDecline={props.onDecline}
      fpsRef={props.fpsRef}
      onReady={props.onReady}
    >
      {props.children}
      <LabMonitor live={view === "computer"} table={props.table}>
        {props.screen}
      </LabMonitor>
      <RadioProp {...props.radio} />
      {at && <PointerArrow at={at.at.clone().setY(at.top ?? 0.066)} size={1} />}
      {at && <PulseRing at={at.at.clone().setY(0.0015)} radius={at.ring ?? 0.053} />}
    </LabStage>
  );
}
