import { useMemo } from "react";
import * as THREE from "three";
import { isRich, type Quality } from "./quality";

/** Borosilicate glass. High quality refracts (transmission); low is see-through. */
export function useGlass(quality: Quality, thickness: number) {
  return useMemo(() => {
    const m =
      isRich(quality)
        ? new THREE.MeshPhysicalMaterial({
            // Thicker optical path and a faint green edge tint, like real
            // borosilicate: the glass bends the background enough to see.
            transmission: 1,
            thickness: thickness * 2.5,
            roughness: 0.035,
            ior: 1.5,
            color: new THREE.Color("#f4f8f6"),
            attenuationColor: new THREE.Color("#cfe3da"),
            attenuationDistance: 0.12,
            specularIntensity: 1,
            clearcoat: 1,
            clearcoatRoughness: 0.03,
            envMapIntensity: 1.7,
            side: THREE.DoubleSide,
          })
        : new THREE.MeshPhysicalMaterial({
            color: new THREE.Color("#eef5f8"),
            transparent: true,
            opacity: 0.26,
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
  chrome: () => new THREE.MeshPhysicalMaterial({ color: "#d4d8dc", roughness: 0.1, metalness: 1, anisotropy: 0.25 }),
  /** Stainless with a brushed grain: highlights stretch along the brushing. */
  brushedSteel: () => new THREE.MeshPhysicalMaterial({ color: "#bcc2c8", roughness: 0.3, metalness: 1, anisotropy: 0.75, anisotropyRotation: Math.PI / 2 }),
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
