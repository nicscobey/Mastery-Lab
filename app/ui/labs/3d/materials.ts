import { useMemo } from "react";
import * as THREE from "three";
import type { Quality } from "./quality";

/** Borosilicate glass. High quality refracts (transmission); low is see-through. */
export function useGlass(quality: Quality, thickness: number) {
  return useMemo(() => {
    const m =
      quality === "high"
        ? new THREE.MeshPhysicalMaterial({
            transmission: 1,
            thickness,
            roughness: 0.02,
            ior: 1.47,
            color: new THREE.Color("#ffffff"),
            attenuationColor: new THREE.Color("#e6f2ec"),
            attenuationDistance: 0.6,
            specularIntensity: 1,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.2,
            side: THREE.DoubleSide,
          })
        : new THREE.MeshPhysicalMaterial({
            color: new THREE.Color("#eef5f8"),
            transparent: true,
            opacity: 0.16,
            roughness: 0.02,
            clearcoat: 1,
            envMapIntensity: 1.4,
            side: THREE.DoubleSide,
          });
    // Transparent liquid, drops and printing render after the glass; the
    // glass mustn't hide them in the depth buffer.
    m.depthWrite = false;
    return m;
  }, [quality, thickness]);
}

export const MATERIALS = {
  chrome: () => new THREE.MeshStandardMaterial({ color: "#d4d8dc", roughness: 0.12, metalness: 1 }),
  brushedSteel: () => new THREE.MeshStandardMaterial({ color: "#b9bfc5", roughness: 0.32, metalness: 1 }),
  /** Zinc-plated hardware (clamp thumbscrews). */
  zinc: () => new THREE.MeshStandardMaterial({ color: "#c2c6c4", roughness: 0.38, metalness: 0.9 }),
  /** Hammertone-painted cast iron. */
  castIron: () => new THREE.MeshStandardMaterial({ color: "#2e3a46", roughness: 0.55, metalness: 0.45 }),
  /** PTFE: waxy white. */
  ptfe: () => new THREE.MeshPhysicalMaterial({ color: "#f3f2ee", roughness: 0.48, sheen: 0.4, sheenRoughness: 0.6 }),
  /** Vinyl-coated clamp jaws. */
  vinyl: () => new THREE.MeshStandardMaterial({ color: "#2f6b4f", roughness: 0.62 }),
  /** Blue PTFE retaining nut. */
  blueNut: () => new THREE.MeshPhysicalMaterial({ color: "#2b5fb8", roughness: 0.45, clearcoat: 0.3 }),
  whiteEnamel: () => new THREE.MeshStandardMaterial({ color: "#eef0ef", roughness: 0.45 }),
};

/** A memoized material from MATERIALS (one per component instance). */
export function useMaterial(name: keyof typeof MATERIALS) {
  return useMemo(() => MATERIALS[name](), [name]);
}
