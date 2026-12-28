"use client";

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type { EffectComposer } from "postprocessing";
import type * as THREE from "three";
import { drawOnce } from "./draw-once";
import { limitGlass } from "./glass-limit";

/**
 * What's behind the glass costs less: it's copied from the lab's picture
 * instead of drawn (draw-once.ts), and while the view is still, only where
 * there is glass (glass-limit.ts). At the hologram table there's no such
 * picture to copy (the lab is drawn straight onto the screen), so only the
 * second one counts there.
 */
export function GlassArea({ composer }: { composer: React.RefObject<EffectComposer | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  useEffect(() => limitGlass(gl, scene, () => get().camera as THREE.PerspectiveCamera), [gl, scene, get]);
  useEffect(() => drawOnce(gl, scene, () => get().camera, () => composer.current?.inputBuffer ?? null), [gl, scene, get, composer]);
  return null;
}
