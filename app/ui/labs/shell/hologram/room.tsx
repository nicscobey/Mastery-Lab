"use client";

import * as THREE from "three";
import { periodicTableTexture } from "../stage/textures";
import { HOLO, beamMaterial, useMade } from "./light";
import { PROJECTOR, RAIL } from "./layout";

// Where the hologram table stands: the lab with its lights down, so light is
// what you see. A few flat, unlit surfaces, far cheaper than the bright room.

const FLOOR = -0.9;
const BACK = -2.4;

function wallTexture() {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, "#04080e");
  g.addColorStop(0.55, "#0a1622");
  g.addColorStop(1, "#050b12");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 1024);
  for (let i = 0; i < 8; i += 1) {
    const x = i * 256;
    ctx.fillStyle = "rgb(0 0 0 / 0.55)";
    ctx.fillRect(x - 3, 0, 6, 1024);
    ctx.strokeStyle = "rgb(90 170 215 / 0.10)";
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 22, 60, 212, 640);
    ctx.strokeRect(x + 22, 730, 212, 240);
  }
  // Two strips of light down the wall, and one along it.
  for (const x of [256, 1792]) {
    const s = ctx.createLinearGradient(x - 90, 0, x + 90, 0);
    s.addColorStop(0, "rgb(30 130 200 / 0)");
    s.addColorStop(0.5, "rgb(60 180 240 / 0.38)");
    s.addColorStop(1, "rgb(30 130 200 / 0)");
    ctx.fillStyle = s;
    ctx.fillRect(x - 90, 0, 180, 1024);
    ctx.fillStyle = "#a9ecff";
    ctx.fillRect(x - 4, 40, 8, 900);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function HologramRoom() {
  const made = useMade(() => {
    const wall = wallTexture();
    const chart = periodicTableTexture();
    return {
      wall,
      chart,
      wallM: new THREE.MeshBasicMaterial({ map: wall, toneMapped: false }),
      sideM: new THREE.MeshBasicMaterial({ color: "#060c14", toneMapped: false }),
      chartM: new THREE.ShaderMaterial({
        uniforms: { uMap: { value: chart } },
        vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        // The printed chart turned to light: its dark ink is what glows.
        fragmentShader: `varying vec2 vUv;\nuniform sampler2D uMap;
          void main() {
            float ink = 1.0 - dot(texture2D(uMap, vUv).rgb, vec3(0.333));
            vec2 e = min(vUv, 1.0 - vUv);
            float frame = 1.0 - smoothstep(0.003, 0.006, min(e.x * 1.6, e.y));
            gl_FragColor = vec4(vec3(0.004, 0.02, 0.035) + vec3(0.1, 0.42, 0.62) * (ink * 0.75 + frame * 0.6), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        toneMapped: false,
      }),
      floorM: beamMaterial(
        "",
        `void main() {
          vec2 p = vPos.xy;
          vec2 g = abs(fract(p / 0.6) - 0.5);
          vec2 w = fwidth(p / 0.6);
          float line = max(1.0 - smoothstep(w.x * 0.4, w.x * 1.6, 0.5 - g.x), 1.0 - smoothstep(w.y * 0.4, w.y * 1.6, 0.5 - g.y));
          float far = exp(-dot(p, p) * 0.16);
          float pool = exp(-dot(p * vec2(0.8, 1.2), p * vec2(0.8, 1.2)) * 0.7);
          gl_FragColor = vec4(vec3(0.008, 0.014, 0.022) + vec3(0.03, 0.16, 0.3) * line * far * 0.5 + vec3(0.02, 0.14, 0.36) * pool * (0.2 + 0.8 * uPower), 1.0);
          //finish
        }`,
      ),
    };
  });
  return (
    <group>
      <mesh position={[0, FLOOR, 0]} rotation={[-Math.PI / 2, 0, 0]} material={made.floorM}>
        <planeGeometry args={[9, 6.4]} />
      </mesh>
      <mesh position={[0, 0.7, BACK]} material={made.wallM}>
        <planeGeometry args={[8, 3.6]} />
      </mesh>
      <mesh position={[1.45, 0.72, BACK + 0.03]} material={made.chartM}>
        <planeGeometry args={[1.6, 1]} />
      </mesh>
      {[-4, 4].map((x) => (
        <mesh key={x} position={[x, 0.7, 0.8]} rotation={[0, x < 0 ? Math.PI / 2 : -Math.PI / 2, 0]} material={made.sideM}>
          <planeGeometry args={[6.4, 3.6]} />
        </mesh>
      ))}
      {/* A ring light overhead, like the table's own shape. */}
      <mesh position={[0, 1.75, -0.6]} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.95, 0.985, 96]} />
        <meshBasicMaterial color={HOLO.light} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * Where Salty stands: round to the student's left, facing the middle of the
 * table, close enough that both paws lie on the rail. Turned that way, his
 * two paws are the same distance from the middle, so a round rail meets both.
 */
const ROUND = 0.76;
/** His paws at rest, from where he stands: out to each side, and forward to the rail's near edge (rig.ts: restGoal, at his size). */
const PAWS = { side: 0.189, ahead: 0.335 };
const BACK_OFF = Math.sqrt(RAIL.r ** 2 - PAWS.side ** 2) + PAWS.ahead;
const STAND = { x: -Math.sin(ROUND) * BACK_OFF, z: PROJECTOR.z - Math.cos(ROUND) * BACK_OFF, turn: ROUND };

/** What the shared stage needs to be this place (stage.tsx: `place`). */
export const HOLOGRAM_PLACE = { room: <HologramRoom />, light: 0.3, background: "#05090f", stand: STAND };
