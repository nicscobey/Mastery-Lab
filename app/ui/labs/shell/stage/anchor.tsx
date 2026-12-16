"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { pagePoint } from "./screen";

/**
 * Keeps an element on the page beside a point in the lab (the reading box
 * beside the instrument being read): `dx`, `dy` px from it, kept inside the
 * lab's edges, moved every frame as the camera moves. The element is
 * positioned absolutely in the lab (left/top set here).
 */
export function ScreenAnchor({ at, el, dx = 0, dy = 0 }: { at: THREE.Vector3; el: React.RefObject<HTMLElement | null>; dx?: number; dy?: number }) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const out = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const e = el.current;
    const box = e?.offsetParent?.getBoundingClientRect();
    if (!e || !box) return;
    const p = pagePoint(camera, at, dom.getBoundingClientRect(), out);
    if (!p) return;
    const margin = 8;
    const x = Math.min(Math.max(margin, p.x - box.left + dx), box.width - e.offsetWidth - margin);
    const y = Math.min(Math.max(margin, p.y - box.top + dy - e.offsetHeight / 2), box.height - e.offsetHeight - margin);
    e.style.setProperty("left", `${Math.round(x)}px`);
    e.style.setProperty("top", `${Math.round(y)}px`);
  });
  return null;
}
