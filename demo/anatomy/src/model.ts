import { useEffect, useState } from "react";
import * as THREE from "three";
import { colorOf, type Sys } from "./content";
import { holoClock, beamMaterial } from "@/app/ui/labs/shell/hologram/light";

// A model made of named parts, packed by convert.mjs: one file of numbers and
// one of names. Every part is its own mesh, so it can be lit, faded, hidden,
// clicked or carried by itself.

export type Part = { id: string; key: string | null; name: string; sys: Sys; v: [number, number]; i: [number, number] };
export type Model = { parts: Part[]; geo: Map<string, THREE.BufferGeometry>; middle: Map<string, THREE.Vector3> };

async function load(name: string): Promise<Model> {
  const [info, bin] = await Promise.all([
    fetch(`./models/${name}.json`).then((r) => r.json() as Promise<{ step: number; grainAt?: number; endsAt?: number; armAt?: number; indexAt: number; parts: Part[] }>),
    fetch(`./models/${name}.bin`).then((r) => r.arrayBuffer()),
  ]);
  const geo = new Map<string, THREE.BufferGeometry>();
  const middle = new Map<string, THREE.Vector3>();
  for (const p of info.parts) {
    const ints = new Int16Array(bin, p.v[0] * 6, p.v[1] * 3);
    const at = new Float32Array(ints.length);
    for (let k = 0; k < ints.length; k += 1) at[k] = ints[k] * info.step;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(at, 3));
    if (info.grainAt) {
      const grain = new Int16Array(bin, info.grainAt + p.v[0] * 4, p.v[1] * 2), two = new Float32Array(grain.length);
      for (let k = 0; k < two.length; k += 1) two[k] = grain[k] / (k % 2 ? 1000 : 10);
      g.setAttribute("grain", new THREE.BufferAttribute(two, 2));
    }
    if (info.endsAt) {
      const ends = new Int16Array(bin, info.endsAt + p.v[0] * 2, p.v[1]), one = new Float32Array(ends.length);
      for (let k = 0; k < one.length; k += 1) one[k] = ends[k] / 1000;
      g.setAttribute("ends", new THREE.BufferAttribute(one, 1));
    }
    if (info.armAt) {
      const arm = new Int16Array(bin, info.armAt + p.v[0] * 2, p.v[1]), one = new Float32Array(arm.length);
      for (let k = 0; k < one.length; k += 1) one[k] = arm[k] / 1000;
      g.setAttribute("arm", new THREE.BufferAttribute(one, 1));
    }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, info.indexAt + p.i[0] * 2, p.i[1]), 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.computeBoundingBox();
    geo.set(p.id, g);
    middle.set(p.id, g.boundingBox!.getCenter(new THREE.Vector3()));
  }
  return { parts: info.parts, geo, middle };
}
const loading = new Map<string, Promise<Model>>();
export function useModel(name: string, wanted = true) {
  const [got, setGot] = useState<{ name: string; model: Model } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    if (!loading.has(name)) loading.set(name, load(name));
    loading.get(name)!.then((m) => here && setGot({ name, model: m }), () => { loading.delete(name); if (here) setFailed(true); });
    return () => { here = false; };
  }, [name, wanted]);
  return { model: got?.name === name ? got.model : null, failed };
}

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
