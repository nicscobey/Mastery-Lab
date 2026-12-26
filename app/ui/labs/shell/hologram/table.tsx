"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../pick";
import { SALTY_LAYER } from "../stage/layers";
import { HOLO, beamMaterial, haloMaterial, holoClock, setLight, useMade } from "./light";
import { PROJECTOR, RAIL, TABLE } from "./places";
import { runTurntable, turntable, useTurnTable } from "./turntable";

// The hologram table: where every lab shows what's too small to see (atoms,
// ions, molecules, electrons), and where students work with it by hand. The
// table, its projector and the light over it are here; what floats in that
// light is the lab's (children, from the middle of the projector, table top
// y = 0). It turns on when `on` does. The top is round and turns: students
// drag it, and the hologram goes round with it (turntable.ts). The pads they
// take things from float over it, and the rail behind it stands on its own,
// so those stay where they are.

/** Light lines let into the top, and arrows round its rim: it turns. */
function inlayTexture() {
  const S = 2048;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d")!;
  const px = S / 2 / TABLE.r;
  ctx.translate(S / 2, S / 2);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const at = (r: number, a: number): [number, number] => [r * px * Math.cos(a), r * px * Math.sin(a)];
  const draw = (path: () => void) => {
    for (const [w, color] of [[15, "rgb(20 90 140 / 0.35)"], [4.5, "rgb(110 225 255 / 0.9)"]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      path();
      ctx.stroke();
    }
  };
  const line = (points: [number, number][]) => draw(() => points.forEach(([r, a], i) => (i ? ctx.lineTo(...at(r, a)) : ctx.moveTo(...at(r, a)))));
  const sixth = Math.PI / 3;
  for (let i = 0; i < 6; i += 1) {
    const a = i * sixth;
    // Out from the projector, then along.
    line([[0.275, a - 0.12], [0.36, a - 0.12], [0.41, a - 0.03], [0.5, a - 0.03]]);
    line([[0.275, a + 0.12], [0.33, a + 0.12], [0.38, a + 0.24], [0.44, a + 0.24]]);
    draw(() => ctx.arc(0, 0, 0.44 * px, a + 0.24, a + 0.62));
    for (let k = 0; k < 4; k += 1) line([[0.33, a + 0.4 + k * 0.07], [0.375, a + 0.44 + k * 0.07]]);
    // An arrow each way.
    const r = 0.553;
    draw(() => ctx.arc(0, 0, r * px, a + 0.2, a + 0.85));
    line([[r - 0.017, a + 0.245], [r, a + 0.2], [r + 0.017, a + 0.245]]);
    line([[r - 0.017, a + 0.805], [r, a + 0.85], [r + 0.017, a + 0.805]]);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Part of a ring lying flat: from angle -half to half round the far side, `wide` across, `tall` down from `top`. */
function arc(r: number, wide: number, top: number, tall: number, half: number, bevel = 0) {
  const shape = new THREE.Shape();
  // Drawn flat, then laid down: up the page is away from the student.
  shape.absarc(0, 0, r + wide - bevel, Math.PI / 2 - half, Math.PI / 2 + half, false);
  shape.absarc(0, 0, r + bevel, Math.PI / 2 + half, Math.PI / 2 - half, true);
  const g = new THREE.ExtrudeGeometry(shape, { depth: tall - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 72 });
  g.translate(0, 0, top - tall + bevel);
  g.rotateX(-Math.PI / 2);
  return g;
}
export function HologramTable({ on, pickId, live, children }: { on: boolean; /** What clicking the table is (shell/pick.tsx). */ pickId: string; /** Something is being held over it: the projector brightens. */ live?: React.RefObject<number>; children?: React.ReactNode }) {
  const body = useRef<THREE.Group>(null);
  const pick = usePick(pickId, body);
  const lamp = useRef<THREE.PointLight>(null);
  const inlay = useRef<THREE.Mesh>(null);
  const top = useRef<THREE.Group>(null);
  const turn = useTurnTable();
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const made = useMade(() => {
    const map = inlayTexture();
    const inlay = new THREE.PlaneGeometry(TABLE.r * 2, TABLE.r * 2);
    inlay.rotateX(-Math.PI / 2);
    const tall = 0.56;
    const beam = new THREE.CylinderGeometry(PROJECTOR.r * 1.22, PROJECTOR.r * 0.9, tall, 64, 1, true);
    beam.translate(0, tall / 2, 0);
    return {
      map,
      inlay,
      beam,
      top: new THREE.CylinderGeometry(TABLE.r, TABLE.r - 0.014, TABLE.thick, 96),
      edge: new THREE.CylinderGeometry(TABLE.r + 0.003, TABLE.r + 0.003, 0.014, 96, 1, true),
      ledge: arc(RAIL.r, RAIL.wide, RAIL.top, RAIL.tall, RAIL.half, 0.008),
      strip: arc(RAIL.r - 0.0015, 0.003, RAIL.top - 0.024, 0.004, RAIL.half - 0.03),
      // Down to the floor: it holds the rail up, and Salty stands behind it.
      wall: arc(RAIL.r + 0.012, 0.024, RAIL.top - RAIL.tall, RAIL.top - RAIL.tall - TABLE.floor, RAIL.half - 0.02),
      skirt: new THREE.CylinderGeometry(0.46, 0.36, 0.76, 64, 1, true),
      foot: new THREE.CylinderGeometry(0.44, 0.46, 0.05, 64),
      disc: new THREE.CircleGeometry(PROJECTOR.r, 72),
      rim: new THREE.RingGeometry(PROJECTOR.r - 0.012, PROJECTOR.r + 0.022, 96),
      topM: new THREE.MeshStandardMaterial({ color: "#34424f", roughness: 0.46, metalness: 0.35 }),
      footM: new THREE.MeshStandardMaterial({ color: "#10161e", roughness: 0.5, metalness: 0.4 }),
      stripM: new THREE.MeshBasicMaterial({ color: "#9deaff", toneMapped: false }),
      // The rim's light, in lengths with gaps between, so it's seen to turn.
      edgeM: new THREE.ShaderMaterial({
        uniforms: { ...holoClock },
        vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec2 vUv;\nuniform float uPower;
          void main() {
            float lit = step(abs(fract(vUv.x * 12.0) - 0.5), 0.455);
            float grip = step(abs(fract(vUv.x * 12.0) - 0.5), 0.13) * step(0.5, fract(vUv.x * 168.0));
            gl_FragColor = vec4(mix(vec3(0.03, 0.08, 0.12), vec3(0.34, 0.82, 1.0) * (0.25 + 0.75 * uPower), lit * (1.0 - grip)), 1.0);
            #include <colorspace_fragment>
          }`,
        toneMapped: false,
      }),
      inlayM: new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      rimM: haloMaterial(HOLO.pale, PROJECTOR.r - 0.012, PROJECTOR.r + 0.022, 1.1),
      // The edge's light running down the sides, over dark panels.
      skirtM: new THREE.ShaderMaterial({
        uniforms: { ...holoClock },
        vertexShader: "varying vec3 vPos;\nvoid main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec3 vPos;\nuniform float uPower;
          void main() {
            float down = clamp(0.5 - vPos.y / 0.76, 0.0, 1.0);
            vec3 glow = mix(vec3(0.02, 0.24, 0.62), vec3(0.1, 0.05, 0.42), down) * pow(1.0 - down, 2.6) * 0.8;
            float seam = smoothstep(0.0, 0.02, abs(fract(atan(vPos.x, vPos.z) * 1.90986 + 0.5) - 0.5));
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
    runTurntable(d, still);
    if (top.current) top.current.rotation.y = turntable.yaw;
    if (inlay.current) (inlay.current.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.5 * p.value;
  });
  return (
    <>
      <group position={[0, 0, PROJECTOR.z]}>
        <group {...pick} onPointerDown={turn}>
          <group ref={top}>
            <group ref={body}>
              <mesh geometry={made.top} material={made.topM} position={[0, -TABLE.thick / 2, 0]} />
            </group>
            <mesh geometry={made.edge} material={made.edgeM} position={[0, -0.016, 0]} />
            <mesh ref={inlay} geometry={made.inlay} material={made.inlayM} position={[0, 0.0008, 0]} renderOrder={1} raycast={() => null} />
          </group>
          <mesh geometry={made.skirt} material={made.skirtM} position={[0, -TABLE.thick - 0.38, 0]} />
          <mesh geometry={made.foot} material={made.footM} position={[0, -TABLE.thick - 0.785, 0]} />
        </group>
        <mesh geometry={made.ledge} material={made.topM} />
        <mesh geometry={made.wall} material={made.footM} raycast={() => null} />
        <mesh geometry={made.strip} material={made.stripM} raycast={() => null} />
      </group>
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
