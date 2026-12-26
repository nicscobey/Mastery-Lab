"use client";

import { createPortal } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import { mergeStatic } from "./static-merge";

/**
 * Things that never move, never change and can't be clicked, drawn as few
 * joined pieces (static-merge.ts). Write them as usual; wrap parts of the
 * room in `<group userData={{ region: "…" }}>` so a part out of view is
 * skipped. They're built outside the scene, and only the joined pieces go in
 * it. Built again when `version` changes (new materials).
 */
export function StaticGroup({ version, children }: { version: unknown; children: React.ReactNode }) {
  const [source] = useState(() => new THREE.Group());
  const out = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const group = out.current;
    if (!group) return;
    const { meshes, dispose } = mergeStatic(source);
    if (meshes.length) group.add(...meshes);
    return () => {
      group.remove(...meshes);
      dispose();
    };
  }, [source, version]);
  return (
    <>
      {createPortal(children, source)}
      <group ref={out} />
    </>
  );
}
