"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { SAMPLE_DISH } from "./index";

/** The dish (its samples are drawn by the lab, where they are). */
export function SampleDish() {
  const profile = useMemo(
    () =>
      [
        [0, 0],
        [SAMPLE_DISH.r - 0.012, 0],
        [SAMPLE_DISH.r, SAMPLE_DISH.h],
        [SAMPLE_DISH.r - 0.002, SAMPLE_DISH.h],
        [SAMPLE_DISH.r - 0.013, 0.002],
        [0, 0.002],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );
  return (
    <mesh castShadow receiveShadow>
      <latheGeometry args={[profile, 48]} />
      <meshStandardMaterial color="#f4f1ea" roughness={0.35} side={THREE.DoubleSide} />
    </mesh>
  );
}

export { MetalSample } from "../metal-sample/model";
