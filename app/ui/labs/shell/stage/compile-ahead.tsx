"use client";

import { useFrame } from "@react-three/fiber";
import type { EffectComposer } from "postprocessing";
import { useRef } from "react";
import type * as THREE from "three";
import type { Quality } from "./quality";

/**
 * Asks for all the lab's shaders at once, whenever new things have come into
 * it, before they're drawn. The graphics driver works on several at a time.
 * Left to the drawing, each is asked for and waited for before the next.
 */
export function CompileAhead({ quality, composer }: { quality: Quality; composer: React.RefObject<EffectComposer | null> }) {
  const seen = useRef("");
  useFrame(({ gl, scene, camera }) => {
    let meshes = 0;
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes += 1;
    });
    // With the finishing effects the lab is drawn into their picture, which takes other shaders than the screen.
    const target = composer.current?.inputBuffer ?? null;
    const now = `${quality} ${meshes} ${target !== null}`;
    if (now === seen.current) return;
    seen.current = now;
    const before = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.compile(scene, camera);
    gl.setRenderTarget(before);
  }, -1);
  return null;
}
