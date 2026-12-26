"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { ballMaterial, holoClock, useMade } from "./light";

// Atoms, ions and electrons as balls of light, with their symbols on them,
// for any lab. However many there are, it's one draw for the balls and one
// for each different symbol. The lab says where they are, every frame.

/** What's written on a ball: always toward the student, whichever way the table is turned. */
export type Mark = { text: string; color: string; halo?: string } | /** A circle round it, as high as its size. */ { ring: string };
export type Pen = {
  ball: (x: number, y: number, z: number, r: number, color: string) => void;
  /** `mark`: which of the marks. `lift`: how far toward the student, from the ball's middle. */
  mark: (mark: number, x: number, y: number, z: number, size: number, lift: number) => void;
};

const colors = new Map<string, THREE.Color>();
/** A color as light: never so deep that it's lost in a dark room. */
function lit(hex: string) {
  let c = colors.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
    c.setHSL(hsl.h, Math.min(1, hsl.s * 1.1), Math.max(hsl.l, 0.42));
    colors.set(hex, c);
  }
  return c;
}

function markTexture(mark: Mark) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  if ("ring" in mark) {
    ctx.strokeStyle = mark.ring;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(128, 64, 56, 0, Math.PI * 2);
    ctx.stroke();
    return asTexture(c);
  }
  const { text, color, halo } = mark;
  ctx.font = "700 92px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = 18;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 128, 68, 230);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 68, 230);
  return asTexture(c);
}
function asTexture(c: HTMLCanvasElement) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
/** Flat, facing the student, and just in front of its ball: `instanceMatrix` holds its place, its size (x) and its lift (z). */
const markMaterial = (map: THREE.Texture) =>
  new THREE.ShaderMaterial({
    uniforms: { ...holoClock, uMap: { value: map } },
    vertexShader: `varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        float s = length(modelMatrix[0].xyz);
        mv.xyz += normalize(-mv.xyz) * instanceMatrix[2][2] * s;
        mv.xy += position.xy * vec2(2.0, 1.0) * instanceMatrix[0][0] * s;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vUv;\nuniform sampler2D uMap;\nuniform float uPower;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        if (c.a < 0.02) discard;
        gl_FragColor = vec4(c.rgb, c.a * uPower);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

const m4 = new THREE.Matrix4();
const e = m4.elements;
function place(x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  m4.identity();
  [e[0], e[5], e[10], e[12], e[13], e[14]] = [sx, sy, sz, x, y, z];
  return m4;
}

/** `max`: the most balls (and the most of one mark) there can be. `draw` is called every frame. Give it a new `key` when `marks` change. */
export function HoloParticles({ marks, max, draw }: { marks: readonly Mark[]; max: number; draw: (pen: Pen) => void }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const signs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const made = useMade(() => ({ ball: new THREE.SphereGeometry(1, 24, 16), light: ballMaterial(null), plate: new THREE.PlaneGeometry(1, 1) }));
  const maps = useMade(() => Object.fromEntries(marks.map((m, i) => [i, markTexture(m)])));
  const materials = useMade(() => Object.fromEntries(marks.map((_, i) => [i, markMaterial(maps[i])])));
  const pen = useMemo<Pen>(
    () => ({
      ball(x, y, z, r, color) {
        const m = balls.current!;
        if (m.count >= max) return;
        m.setColorAt(m.count, lit(color));
        m.setMatrixAt(m.count++, place(x, y, z, r, r, r));
      },
      mark(mark, x, y, z, size, lift) {
        const m = signs.current[mark];
        if (m && m.count < max) m.setMatrixAt(m.count++, place(x, y, z, size, size, lift));
      },
    }),
    [max],
  );
  useFrame(() => {
    const m = balls.current;
    if (!m) return;
    m.count = 0;
    for (const s of signs.current) if (s) s.count = 0;
    draw(pen);
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    for (const s of signs.current) if (s) s.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh
        ref={(m) => {
          // The colors are made at once, so the shader is built with them.
          if (m && !m.instanceColor) m.setColorAt(0, lit("#ffffff"));
          balls.current = m;
        }}
        args={[made.ball, made.light, max]}
        frustumCulled={false}
        raycast={() => null}
      />
      {marks.map((_, i) => (
        <instancedMesh key={i} ref={(m) => void (signs.current[i] = m)} args={[made.plate, materials[i], max]} frustumCulled={false} renderOrder={4} raycast={() => null} />
      ))}
    </>
  );
}
