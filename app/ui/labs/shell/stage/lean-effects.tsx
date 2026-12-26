"use client";

import { useFrame } from "@react-three/fiber";
import { CopyPass, EffectPass, type EffectComposer } from "postprocessing";

/**
 * Leaves out two steps of the finishing effects that don't change the
 * picture, and cost about a third of each frame on a laptop's built-in
 * graphics:
 *
 * - Only the lab itself has edges to smooth. The composer also keeps several
 *   samples for each pixel while it works on the finished picture, which
 *   has none.
 * - The last effect draws straight to the screen, instead of into a picture
 *   that's then copied there.
 */
export function leanEffects(composer: EffectComposer) {
  const { outputBuffer, passes } = composer;
  if (outputBuffer.samples !== 0) {
    outputBuffer.samples = 0;
    outputBuffer.dispose(); // made again, without them, when it's next drawn into
  }
  const last = passes[passes.length - 1];
  if (last instanceof CopyPass && passes[passes.length - 2] instanceof EffectPass) composer.removePass(last);
}

/** Checked before each frame: the composer builds its steps again when the graphics change. */
export function LeanEffects({ composer }: { composer: React.RefObject<EffectComposer | null> }) {
  useFrame(() => {
    if (composer.current) leanEffects(composer.current);
  });
  return null;
}
