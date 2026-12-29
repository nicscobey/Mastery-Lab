import * as THREE from "three";
import { holoClock, beamMaterial } from "@/app/ui/labs/shell/hologram/light";
import { useModelAt, type Model as Any, type Part as AnyPart } from "@/app/ui/labs/dissection/body-model";
import { colorOf, type Sys } from "./content";

export type Part = Omit<AnyPart, "sys"> & { sys: Sys };
export type Model = Omit<Any, "parts"> & { parts: Part[] };
/** The demo's own two models. */
export const useModel = (name: string) => useModelAt(`./models/${name}.bin`) as { model: Model | null; failed: boolean };

/** The box round some parts. */
export function boxOf(m: Model, ids: Iterable<string>) {
  const b = new THREE.Box3();
  for (const id of ids) b.union(m.geo.get(id)!.boundingBox!);
  return b;
}

// Solid light, like the shared balls of light (light.ts: ballMaterial): shaded
// enough to read the shape, a bright rim, faint scan lines. Unlit, so cheap.
function solid(color: string, glow: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...holoClock, uColor: { value: new THREE.Color(color) }, uGlow: { value: glow } },
    vertexShader: `varying vec3 vN;\nvarying vec3 vV;\nvarying float vY;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * w;
        vN = normalMatrix * normal; vV = -mv.xyz; vY = w.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vN;\nvarying vec3 vV;\nvarying float vY;\nuniform vec3 uColor;\nuniform float uGlow;\nuniform float uTime;\nuniform float uPower;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        float facing = clamp(dot(n, normalize(vV)), 0.0, 1.0);
        float key = clamp(dot(n, normalize(vec3(-0.45, 0.75, 0.5))), 0.0, 1.0);
        vec3 c = uColor * (0.12 + 0.62 * key + 0.2 * facing);
        c += (uColor * 0.45 + vec3(0.05, 0.2, 0.28)) * pow(1.0 - facing, 2.6);
        c += uColor * uGlow;
        c *= 0.96 + 0.04 * sin(vY * 1500.0 - uTime * 4.0);
        gl_FragColor = vec4(c * uPower, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
/** Only its edge shows: for what's around the thing to look at. */
const edge = (color: string, strength: number) =>
  beamMaterial("", `uniform vec3 uColor;\nuniform float uStrength;
    void main() {
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
      gl_FragColor = vec4(uColor * (rim + 0.03) * uStrength * uPower, 1.0);
      //finish
    }`, { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } });

export type Look = "solid" | "lit" | "ghost" | "skin" | "gold" | "hidden";
const made = new Map<string, THREE.ShaderMaterial>();
/** Shared by every part that looks the same. */
export function lookOf(look: Look, sys: Sys, color = colorOf(sys)) {
  const key = look === "solid" || look === "lit" ? `${look} ${color}` : look;
  let m = made.get(key);
  if (!m) {
    m = look === "solid" ? solid(color, 0) : look === "lit" ? solid(color, 0.35) : look === "gold" ? edge("#ffc24a", 1.1) : look === "skin" ? edge("#2f9fd8", 0.34) : edge("#3f9cc4", 0.2);
    made.set(key, m);
  }
  return m;
}

const chambers = new Map<string, THREE.ShaderMaterial>();
/** A chamber or vessel to see into: blue for blood on its way to the lungs, red for blood on its way to the body. */
export function chamberLook(side: "right" | "left") {
  let m = chambers.get(side);
  if (!m) chambers.set(side, (m = edge(side === "right" ? "#3f7dff" : "#ff4348", 0.5)));
  return m;
}
