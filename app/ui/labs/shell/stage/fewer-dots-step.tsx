"use client";

import { useFrame, useThree } from "@react-three/fiber";
import type { EffectComposer } from "postprocessing";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type * as THREE from "three";
import { allDots, canBuild, fewerDots, readFiner, watchDots } from "./fewer-dots";

/** Whether the lab is drawn with fewer dots and built up to full size (fewer-dots.ts). */
export function useFewerDots(wanted: boolean) {
  const gl = useThree((s) => s.gl);
  const all = useSyncExternalStore(watchDots, allDots, () => true);
  return wanted && !all && canBuild(gl);
}

/** Does it, for as long as it's in the lab. The composer is made again when the graphics change: checked before each frame. */
export function FewerDots({ composer }: { composer: React.RefObject<EffectComposer | null> }) {
  const get = useThree((s) => s.get);
  const at = useRef<{ composer: EffectComposer; undo: () => void } | null>(null);
  // Before the shaders are asked for (compile-ahead.tsx), so none is made twice.
  useFrame(({ gl, scene }) => {
    readFiner(scene, true);
    if (at.current?.composer === composer.current) return;
    at.current?.undo();
    at.current = composer.current && { composer: composer.current, undo: fewerDots(gl, scene, () => get().camera as THREE.PerspectiveCamera, composer.current) };
  }, -2);
  useEffect(
    () => () => {
      at.current?.undo();
      at.current = null;
    },
    [],
  );
  return null;
}
