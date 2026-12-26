"use client";

import { RoundedBox } from "../shell/stage/rounded-box";
import * as THREE from "three";
import { TANK } from "@/lib/labs/guided/tank";
import { PROJECTOR } from "../shell/hologram/layout";
import type { Pen } from "../shell/hologram/particles";

// What the labs with a solution in the light share: where the tank is, the
// shapes of ions made of several atoms, and the real things on the pads.

/** The tank's middle, in the light, and how much larger than its own units (lib/labs/guided/tank.ts) it's drawn. */
export const TANK_AT = new THREE.Vector3(0, 0.262, PROJECTOR.z);
export const TANK_SCALE = 1.3;
export const TANK_SIZE = { r: TANK.r * TANK_SCALE, tall: (TANK.top - TANK.bottom) * TANK_SCALE };
/** Let go of something this near the middle and it goes in. */
export const TANK_REACH = 0.27;
/** The displays, over it. */
export const READOUTS_AT: [number, number, number] = [0, 0.555, PROJECTOR.z - 0.03];

const OXYGEN = "#d6332c";
const HYDROGEN = "#f4f6f8";
/** Four corners of a tetrahedron, one straight up; and three round a middle. */
const FOUR = [[0, 1, 0], [0.94, -0.33, 0], [-0.47, -0.33, 0.82], [-0.47, -0.33, -0.82]];
const THREE_ROUND = [[0, 1, 0], [0.87, -0.5, 0], [-0.87, -0.5, 0]];
/** An ion as a ball, or a polyatomic one as its atoms, joined. `color`: its own, or its middle atom's. */
export function drawIon(pen: Pen, id: string, x: number, y: number, z: number, r: number, color: string) {
  if (id === "OH") {
    pen.ball(x - r * 0.2, y, z, r * 0.78, OXYGEN);
    return pen.ball(x + r * 0.58, y + r * 0.3, z, r * 0.44, HYDROGEN);
  }
  const outer = id === "NO3" || id === "CO3" ? THREE_ROUND : ["SO4", "PO4", "NH4"].includes(id) ? FOUR : null;
  if (!outer) return pen.ball(x, y, z, r * 0.96, color);
  pen.ball(x, y, z, r * 0.6, color);
  for (const [ox, oy, oz] of outer) pen.ball(x + ox * r * 0.62, y + oy * r * 0.62, z + oz * r * 0.62, r * (id === "NH4" ? 0.36 : 0.46), id === "NH4" ? HYDROGEN : OXYGEN);
}
/** Its symbol is drawn a little smaller on these, so it fits. */
export const isJoined = (id: string) => ["SO4", "PO4", "NH4", "NO3", "CO3"].includes(id);

/** A real thing's own color, lit enough to tell in the dark room. */
export const glows = (color: string) => ({ color, emissive: color, emissiveIntensity: 0.5, toneMapped: false });

const outline = [[0.0205, 0], [0.0215, 0.003], [0.0215, 0.044], [0.018, 0.051], [0.0105, 0.056], [0.0105, 0.061], [0, 0.061]].map(([x, y]) => new THREE.Vector2(x, y));
/** A dropper bottle of something, standing on its pad. */
export function DropperBottle({ color }: { color: string }) {
  return (
    <group>
      <mesh>
        <latheGeometry args={[outline, 40]} />
        <meshStandardMaterial {...glows(color)} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.066, 0]}>
        <cylinderGeometry args={[0.0115, 0.0125, 0.012, 28]} />
        <meshStandardMaterial color="#28323d" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.082, 0]}>
        <capsuleGeometry args={[0.0062, 0.014, 8, 20]} />
        <meshStandardMaterial color="#39434e" roughness={0.75} />
      </mesh>
    </group>
  );
}

/** A little beaker of water, with ice in it or not. */
export function Beaker({ color, ice = false }: { color: string; ice?: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.024, 0]}>
        <cylinderGeometry args={[0.028, 0.028, 0.046, 40]} />
        <meshStandardMaterial {...glows(color)} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      {ice &&
        [[-0.011, 0.004], [0.011, 0.007], [0.001, -0.012]].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.044 + i * 0.002, z]} rotation={[0.3 * i, 0.6 * i, 0.2]}>
            <boxGeometry args={[0.017, 0.017, 0.017]} />
            <meshStandardMaterial {...glows("#eaf6ff")} roughness={0.2} />
          </mesh>
        ))}
      <mesh position={[0, 0.066, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.03, 0.0011, 8, 48]} />
        <meshBasicMaterial color="#cfeeff" />
      </mesh>
      <mesh position={[0, 0.033, 0]} renderOrder={2}>
        <cylinderGeometry args={[0.03, 0.03, 0.066, 40, 1, true]} />
        <meshBasicMaterial color="#cfeeff" transparent opacity={0.16} depthWrite={false} side={2} />
      </mesh>
    </group>
  );
}

/** A small hot plate, standing on its pad. */
export function HotPlate() {
  return (
    <>
      <RoundedBox args={[0.068, 0.02, 0.06]} radius={0.004} position={[0, 0.01, 0]}>
        <meshStandardMaterial {...glows("#e4e8ec")} roughness={0.5} />
      </RoundedBox>
      <mesh position={[0, 0.0235, 0]}>
        <cylinderGeometry args={[0.026, 0.026, 0.007, 36]} />
        <meshStandardMaterial {...glows("#e4572e")} roughness={0.6} />
      </mesh>
    </>
  );
}
