"use client";

import type { ThreeElements } from "@react-three/fiber";
import { roundedBoxGeometry, type BoxSize } from "./rounded-box-geometry";

/** A box with rounded edges. Use this in labs, not drei's: it's the same shape, built once for each size (rounded-box-geometry.ts). */
export function RoundedBox({ args, radius, smoothness = 4, children, ...rest }: Omit<ThreeElements["mesh"], "args" | "geometry"> & { args: BoxSize; radius: number; smoothness?: number }) {
  return (
    <mesh geometry={roundedBoxGeometry(args, radius, smoothness)} {...rest}>
      {children}
    </mesh>
  );
}
