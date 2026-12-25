"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { pagePoint } from "./screen";

/** How far under the point, px, when there is no room beside it. */
const BELOW = 28;

/**
 * Keeps an element on the page beside a point in the lab (the reading box
 * beside the instrument being read): `dx`, `dy` px from it, kept inside the
 * lab's edges, moved every frame as the camera moves. The element is
 * positioned absolutely in the lab (left/top set here). `elseBelow`: with no
 * room beside the point (a phone), just below it, so it never covers a level
 * being read there.
 */
export function ScreenAnchor({ at, el, dx = 0, dy = 0, elseBelow = false }: { at: THREE.Vector3; el: React.RefObject<HTMLElement | null>; dx?: number; dy?: number; elseBelow?: boolean }) {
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
    const beside = !elseBelow || x >= p.x - box.left + dx - 1;
    const y = Math.min(Math.max(margin, p.y - box.top + (beside ? dy - e.offsetHeight / 2 : BELOW)), box.height - e.offsetHeight - margin);
    e.style.setProperty("left", `${Math.round(x)}px`);
    e.style.setProperty("top", `${Math.round(y)}px`);
  });
  return null;
}
