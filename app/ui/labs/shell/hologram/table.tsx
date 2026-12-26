"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { usePick } from "../pick";
import { SALTY_LAYER } from "../stage/layers";
import { HOLO, beamMaterial, haloMaterial, holoClock, setLight, useMade } from "./light";

// The hologram table: where every lab shows what's too small to see (atoms,
// ions, molecules, electrons), and where students work with it by hand. The
// table, its projector and the light over it are here; what floats in that
// light is the lab's (children, from the middle of the projector, table top
// y = 0). It turns on when `on` does.

/** The top: an eight-sided slab, its edges in the room. Salty rests his paws on the far one. */
export const TABLE = { x: 0.92, back: -0.46, front: 0.47, cut: 0.2, thick: 0.05, floor: -0.9 };
/** The projector set into the top. */
export const PROJECTOR = { z: -0.075, r: 0.23 };

function outline(grow: number) {
  const { x, back, front, cut } = TABLE;
  const X = x + grow;
  const b = -back + grow;
  const f = -front - grow;
  // Drawn flat, then laid down: up the page is away from the student.
  return new THREE.Shape([
    [-X + cut, f],
    [X - cut, f],
    [X, f + cut],
    [X, b - cut * 0.7],
    [X - cut * 0.7, b],
    [-X + cut * 0.7, b],
    [-X, b - cut * 0.7],
    [-X, f + cut],
  ].map(([px, py]) => new THREE.Vector2(px, py)));
}
const slab = (grow: number, depth: number, bevel = 0) => {
  const g = new THREE.ExtrudeGeometry(outline(grow - bevel), { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
  g.translate(0, 0, bevel - depth);
  g.rotateX(-Math.PI / 2);
  return g;
};

/** Light lines let into the top: from the projector out to the edges, and vents either side. */
function inlayTexture() {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext("2d")!;
  const at = (x: number, z: number): [number, number] => [((x + 1) / 2) * 2048, ((z + 0.5) / 1) * 1024];
  ctx.lineCap = "round";
  const line = (points: [number, number][], width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(...at(...p)) : ctx.moveTo(...at(...p))));
    ctx.stroke();
  };
  for (const [w, color] of [[16, "rgb(20 90 140 / 0.35)"], [4, "rgb(110 225 255 / 0.9)"]] as const) {
    for (const s of [-1, 1]) {
      line([[s * 0.275, -0.075], [s * 0.42, -0.075], [s * 0.5, -0.12], [s * 0.84, -0.12]], w, color);
      line([[s * 0.24, 0.08], [s * 0.36, 0.2], [s * 0.36, 0.3]], w, color);
      for (let i = 0; i < 5; i += 1) line([[s * (0.52 + i * 0.05), 0.12], [s * (0.6 + i * 0.05), 0.02]], w, color);
      line([[s * 0.5, 0.4], [s * 0.7, 0.4], [s * 0.85, 0.25], [s * 0.85, -0.02]], w, color);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function HologramTable({ on, pickId, live, children }: { on: boolean; /** What clicking the table is (shell/pick.tsx). */ pickId: string; /** Something is being held over it: the projector brightens. */ live?: React.RefObject<number>; children?: React.ReactNode }) {
  const body = useRef<THREE.Group>(null);
  const pick = usePick(pickId, body);
  const lamp = useRef<THREE.PointLight>(null);
  const inlay = useRef<THREE.Mesh>(null);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const made = useMade(() => {
    const map = inlayTexture();
    const inlay = new THREE.PlaneGeometry(2, 1);
    inlay.rotateX(-Math.PI / 2);
    const tall = 0.56;
    const beam = new THREE.CylinderGeometry(PROJECTOR.r * 1.22, PROJECTOR.r * 0.9, tall, 64, 1, true);
    beam.translate(0, tall / 2, 0);
    return {
      map,
      inlay,
      beam,
      top: slab(0, TABLE.thick, 0.006),
      edge: slab(0.004, 0.009),
      ledge: new RoundedBoxGeometry(1.36, 0.1, 0.055, 3, 0.012),
      strip: new THREE.BoxGeometry(1.24, 0.004, 0.002),
      skirt: slab(-0.1, 0.76),
      foot: slab(-0.03, 0.05),
      disc: new THREE.CircleGeometry(PROJECTOR.r, 72),
      rim: new THREE.RingGeometry(PROJECTOR.r - 0.012, PROJECTOR.r + 0.022, 96),
      topM: new THREE.MeshStandardMaterial({ color: "#34424f", roughness: 0.46, metalness: 0.35 }),
      footM: new THREE.MeshStandardMaterial({ color: "#10161e", roughness: 0.5, metalness: 0.4 }),
      edgeM: new THREE.MeshBasicMaterial({ color: "#9deaff", toneMapped: false }),
      inlayM: new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      rimM: haloMaterial(HOLO.pale, PROJECTOR.r - 0.012, PROJECTOR.r + 0.022, 1.1),
      // The edge's light running down the sides, over dark panels.
      skirtM: new THREE.ShaderMaterial({
        uniforms: { ...holoClock },
        vertexShader: "varying vec3 vPos;\nvarying vec3 vWn;\nvoid main() { vPos = position; vWn = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec3 vPos;\nvarying vec3 vWn;\nuniform float uPower;
          void main() {
            float down = clamp(-vPos.y / 0.76, 0.0, 1.0);
            vec3 glow = mix(vec3(0.02, 0.24, 0.62), vec3(0.1, 0.05, 0.42), down) * pow(1.0 - down, 2.6) * 0.8;
            float along = abs(vWn.x) > 0.9 ? vPos.z : vPos.x;
            float seam = smoothstep(0.0, 0.008, abs(fract(along / 0.36 + 0.5) - 0.5) * 0.36);
            vec3 c = vec3(0.012, 0.018, 0.028) + glow * (0.15 + 0.85 * uPower) * (0.35 + 0.65 * seam);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        toneMapped: false,
      }),
      // The projector: rings and spokes, with a sweep going out from the middle.
      discM: beamMaterial(
        "",
        `uniform float uLive;
        void main() {
          vec2 p = vPos.xy / ${PROJECTOR.r.toFixed(3)};
          float r = length(p);
          float a = atan(p.y, p.x) + uTime * 0.05;
          float rings = 1.0 - smoothstep(0.0, 0.03, abs(fract(r * 5.0) - 0.5) * 0.4);
          float ticks = step(0.86, r) * step(0.5, fract(a * 72.0 / 6.28318));
          float spokes = (1.0 - smoothstep(0.0, 0.012, abs(sin(a * 4.0)) * r * 0.25)) * step(0.18, r);
          float sweep = exp(-pow((r - fract(uTime * 0.22) * 1.3) * 9.0, 2.0));
          float core = exp(-r * r * 5.0);
          vec3 c = vec3(0.09, 0.5, 0.78) * (rings * 0.55 + ticks * 0.6 + spokes * 0.4 + sweep * 0.45 + 0.12);
          c += vec3(0.35, 0.8, 1.0) * core * (0.26 + 0.5 * uLive);
          gl_FragColor = vec4(c * uPower, 1.0);
          //finish
        }`,
        { uLive: { value: 0 } },
      ),
      beamM: beamMaterial(
        "",
        `uniform float uLive;
        void main() {
          float up = vUv.y;
          float a = vUv.x * 6.28318;
          float rays = 0.65 + 0.2 * sin(a * 23.0 + uTime * 0.4) + 0.15 * sin(a * 41.0 - uTime * 0.27);
          float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
          float c = pow(1.0 - up, 1.7) * rays * (0.075 + 0.2 * edge) * (1.0 + 0.7 * uLive);
          c *= step(up, uPower * 1.05);
          gl_FragColor = vec4(vec3(0.16, 0.62, 0.95) * c * uPower, 1.0);
          //finish
        }`,
        { uLive: { value: 0 } },
        THREE.DoubleSide,
      ),
    };
  });
  const lit = useRef(0);
  useFrame(({ clock }, dt) => {
    const d = Math.min(dt, 0.05);
    holoClock.uTime.value = still ? 0 : clock.elapsedTime % 1000;
    const p = holoClock.uPower;
    p.value = still ? (on ? 1 : 0) : p.value + ((on ? 1 : 0) - p.value) * (1 - Math.exp(-d * 2.6));
    lit.current += ((live?.current ?? 0) - lit.current) * (1 - Math.exp(-d * 9));
    setLight(made.discM, "uLive", lit.current);
    setLight(made.beamM, "uLive", lit.current);
    if (lamp.current) lamp.current.intensity = 0.12 + 0.55 * p.value;
    if (inlay.current) (inlay.current.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.5 * p.value;
  });
  return (
    <>
      <group {...pick}>
        <group ref={body}>
          <mesh geometry={made.top} material={made.topM} />
          {/* A raised back edge, where Salty rests his paws. */}
          <mesh geometry={made.ledge} material={made.topM} position={[0, 0.045, TABLE.back + 0.045]} />
        </group>
        <mesh geometry={made.edge} material={made.edgeM} position={[0, -0.02, 0]} />
        <mesh geometry={made.skirt} material={made.skirtM} position={[0, -TABLE.thick, 0]} />
        <mesh geometry={made.foot} material={made.footM} position={[0, -TABLE.thick - 0.76, 0]} />
      </group>
      <mesh geometry={made.strip} material={made.edgeM} position={[0, 0.022, TABLE.back + 0.0735]} raycast={() => null} />
      <mesh ref={inlay} geometry={made.inlay} material={made.inlayM} position={[0, 0.0008, 0]} renderOrder={1} raycast={() => null} />
      <group position={[0, 0, PROJECTOR.z]}>
        <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0016, 0]}>
          <mesh geometry={made.disc} material={made.discM} renderOrder={1} raycast={() => null} />
          <mesh geometry={made.rim} material={made.rimM} position={[0, 0, 0.0006]} renderOrder={1} raycast={() => null} />
        </group>
        <mesh geometry={made.beam} material={made.beamM} renderOrder={2} raycast={() => null} />
        {/* The one real light: on Salty's face and the table top. */}
        <pointLight ref={lamp} position={[0, 0.34, 0.02]} color="#7fdcff" intensity={0.5} distance={3.2} decay={1.6} onUpdate={(l) => l.layers.enable(SALTY_LAYER)} />
        {children}
      </group>
    </>
  );
}
