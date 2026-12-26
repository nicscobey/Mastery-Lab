"use client";

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type * as THREE from "three";
import { limitGlass } from "./glass-limit";

/** While the view is still, draws what's behind the glass only where there is glass (glass-limit.ts). */
export function GlassArea() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  useEffect(() => limitGlass(gl, scene, () => get().camera as THREE.PerspectiveCamera), [gl, scene, get]);
  return null;
}
