"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import * as THREE from "three";
import type { Gesture, Mood } from "@/lib/labs/core/guide";
import { pagePoint, overlayRects } from "../stage/screen";
import type { Quality } from "../stage/quality";
import type { FurStyle } from "./fur";
import { MainRender, Portrait } from "./portrait";
import { Salty, type PortraitPose, type SaltyStand, type Target } from "./salty";

/** What Salty is doing now, from the guide (guided mode only). */
export type SaltyCue = {
  furStyle: FurStyle;
  mood: Mood;
  gesture: Gesture;
  at: Target | null;
  speaking: boolean;
  lineKey: number;
  watch: Target | null;
  voice: React.RefObject<number>;
  /** The dialogue panel's portrait slot (drawn into only while it's on the page). */
  slot: React.RefObject<HTMLElement | null>;
  /** What the student's task is about: the camera keeps it out from behind the overlays (the tracker, his bubble). */
  keepClear: Target | null;
  /** Whether 3D Salty is in view (called when that changes): his portrait shows only when he isn't. */
  onVisible: (visible: boolean) => void;
};

/**
 * Salty in the lab: the 3D Salty, his portrait in the dialogue panel, and
 * the check that shows that portrait only while he's out of view. `targets`
 * are where the lab's things are, by the names its script uses. `effects`:
 * the finishing effects are on, and draw the lab. Without them (Low, and the
 * hologram table on every level) it's drawn here, or not at all.
 */
export function SaltyOnStage({ cue, quality, effects, targets, stand }: { cue: SaltyCue; quality: Quality; effects: boolean; targets: Readonly<Record<string, THREE.Vector3>>; stand?: SaltyStand }) {
  const head = useRef<PortraitPose | null>(null);
  return (
    <Suspense fallback={null}>
      <Salty
        quality={quality}
        furStyle={cue.furStyle}
        mood={cue.mood}
        gesture={cue.gesture}
        at={cue.at}
        speaking={cue.speaking}
        lineKey={cue.lineKey}
        watch={cue.watch}
        voice={cue.voice}
        targets={targets}
        stand={stand}
        headRef={head}
      />
      <Portrait slot={cue.slot} head={head} />
      <SaltyWatch head={head} onVisible={cue.onVisible} />
      {!effects && <MainRender />}
    </Suspense>
  );
}

/**
 * Reports whether 3D Salty is in view: his head on screen, well inside the
 * edges and not behind an overlay (checked a few times a second; a change
 * must hold for a moment, so the portrait doesn't flicker at the edge).
 */
function SaltyWatch({ head, onVisible }: { head: React.RefObject<PortraitPose | null>; onVisible: (v: boolean) => void }) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const memory = useRef({ shown: null as boolean | null, since: 0, frame: 0, at: new THREE.Vector3(), out: new THREE.Vector3() });
  useFrame(({ clock }) => {
    const state = memory.current;
    const h = head.current?.head;
    if (!h || state.frame++ % 8 !== 0) return;
    const canvas = dom.getBoundingClientRect();
    h.getWorldPosition(state.at);
    const p = pagePoint(camera, state.at, canvas, state.out);
    const edge = 60;
    const seen =
      p !== null &&
      p.x > canvas.left + edge &&
      p.x < canvas.right - edge &&
      p.y > canvas.top + edge &&
      p.y < canvas.bottom - edge &&
      !overlayRects(dom).some((r) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom);
    const now = clock.elapsedTime;
    if (state.shown === null || seen === state.shown) {
      if (state.shown === null) onVisible(seen);
      state.shown = seen;
      state.since = now;
      return;
    }
    if (now - state.since > 0.35) {
      state.shown = seen;
      state.since = now;
      onVisible(seen);
    }
  });
  return null;
}
