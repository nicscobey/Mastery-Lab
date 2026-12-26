"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ELEMENTS, NAMES, PARTICLES, chargeOf, massNumber, signed, type Particle } from "@/lib/labs/atomic-structure/atoms";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import { usePick } from "../shell/pick";
import { useMaterial } from "../shell/stage/materials";
import { labelTexture } from "../shell/stage/textures";
import { AtomModel, COLORS, useParticles, type ParticleKit } from "./atom-model";
import { BUILDER, DISHES, DISH_IDS, DISH_R, ELECTRON_R, NUCLEON_R } from "./places";
import { RoundedBox } from "../shell/stage/rounded-box";

// The atom builder and its dishes of particles. The builder's three displays
// (mass, element, charge) are what the student reads: they show the atom as
// it is, and in gold what the last particle changed.

export type Off = readonly ("mass" | "name" | "charge")[];

export function AtomBuilder({ bench, cloud, gold, off }: { bench: Bench; cloud: boolean; gold: boolean; off: Off }) {
  const kit = useParticles();
  const body = useRef<THREE.Group>(null);
  const pick = usePick("builder", body);
  const steel = useMaterial("brushedSteel");
  const { base, windowR, middleY } = BUILDER;
  const rim = middleY - windowR;
  return (
    <>
      <group position={[BUILDER.x, 0, BUILDER.z]} {...pick}>
        <group ref={body}>
          <RoundedBox args={[base.w, base.h, base.d]} radius={0.008} position={[0, base.h / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
          </RoundedBox>
          {/* The neck holding the window up. */}
          <RoundedBox args={[0.11, rim - base.h + 0.03, 0.03]} radius={0.006} position={[0, (rim + base.h) / 2, -0.03]} castShadow>
            <meshStandardMaterial color="#c9d0d7" roughness={0.45} metalness={0.3} />
          </RoundedBox>
        </group>
        <mesh position={[0, middleY, -0.012]} material={steel} castShadow>
          <torusGeometry args={[windowR, 0.0085, 20, 96]} />
        </mesh>
        {/* Dark behind the atom, so it stands out from the room. */}
        <mesh position={[0, middleY, -0.022]} castShadow>
          <circleGeometry args={[windowR, 72]} />
          <meshStandardMaterial color="#0c1c30" roughness={0.9} side={THREE.DoubleSide} />
        </mesh>
        <Displays bench={bench} off={off} />
      </group>
      <AtomModel counts={bench.counts} kit={kit} cloud={cloud} gold={gold} />
      {PARTICLES.map((what) => (
        <Dish key={what} what={what} kit={kit} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- the displays

/** What each display says, and what the last particle changed on it. */
export function displaysOf(bench: Bench, off: Off) {
  const { counts, last } = bench;
  const { p } = counts;
  const moved = (yes: boolean, text: string) => (last && yes ? text : null);
  const by = last?.by ?? 0;
  const wasNamed = last?.what === "p";
  return {
    mass: off.includes("mass") ? null : { value: `${counts.p + counts.n + counts.e ? "≈ " : ""}${massNumber(counts)}`, change: moved(last?.what !== "e", signed(by)) },
    name: off.includes("name") ? null : { value: p ? ELEMENTS[p].name : "No element yet", change: moved(wasNamed, "new element") },
    charge: off.includes("charge") ? null : { value: signed(chargeOf(counts)), change: moved(last?.what !== "n", signed(last?.what === "e" ? -by : by)) },
  };
}

/** The displays' picture: drawn afresh each time what they say changes. */
function displayTexture(d: ReturnType<typeof displaysOf>) {
  const c = document.createElement("canvas");
  c.width = 1720;
  c.height = 340;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1d2a22";
  ctx.fillRect(0, 0, 1720, 340);
  const font = "ui-sans-serif, system-ui, Arial, sans-serif";
  const draw = (x: number, w: number, title: string, unit: string, shown: { value: string; change: string | null } | null, size: number) => {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgb(184 245 196 / 0.8)";
    ctx.font = `600 44px ${font}`;
    ctx.fillText(title, x + w / 2, 46);
    ctx.fillStyle = shown ? "#b8f5c4" : "rgb(184 245 196 / 0.45)";
    ctx.font = `700 ${shown ? size : 70}px ${font}`;
    // Narrower if it has to be: "≈ 39 amu" is wider than its display.
    ctx.fillText(shown ? `${shown.value}${unit}` : "off", x + w / 2, 152, w - 50);
    if (shown?.change) {
      ctx.fillStyle = "#ffcf6b";
      ctx.font = `700 80px ${font}`;
      ctx.fillText(shown.change, x + w / 2, 272);
    }
  };
  draw(0, 480, "Mass", " amu", d.mass, 124);
  draw(480, 800, "Element", "", d.name, d.name && d.name.value.length > 11 ? 92 : 120);
  draw(1280, 440, "Charge", "", d.charge, 140);
  ctx.fillStyle = "rgb(184 245 196 / 0.25)";
  ctx.fillRect(480, 30, 4, 280);
  ctx.fillRect(1280, 30, 4, 280);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function Displays({ bench, off }: { bench: Bench; off: Off }) {
  const { panel, base } = BUILDER;
  const says = JSON.stringify(displaysOf(bench, off));
  const picture = useMemo(() => displayTexture(JSON.parse(says)), [says]);
  useEffect(() => () => picture.dispose(), [picture]);
  // A sloped face on the front of the base.
  return (
    <group position={[0, base.h + 0.017, base.d / 2 - 0.012]} rotation={[panel.tilt, 0, 0]}>
      <RoundedBox args={[panel.w + 0.014, panel.h + 0.014, 0.014]} radius={0.004} position={[0, 0, -0.0075]} castShadow>
        <meshStandardMaterial color="#3b4652" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0, 0.0004]}>
        <planeGeometry args={[panel.w, panel.h]} />
        <meshBasicMaterial map={picture} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- the dishes

/** Balls heaped in a dish: six round the edge, one in the middle, three on top. */
const HEAP: [number, number, number][] = [
  [0, 0, 0],
  ...Array.from({ length: 6 }, (_, i): [number, number, number] => [Math.cos((i * Math.PI) / 3), 0, Math.sin((i * Math.PI) / 3)]),
  ...[0.5, 2.6, 4.7].map((a): [number, number, number] => [Math.cos(a) * 0.58, 0.8, Math.sin(a) * 0.58]),
];

function Dish({ what, kit }: { what: Particle; kit: ParticleKit }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(DISH_IDS[what], ref);
  const r = what === "e" ? ELECTRON_R : NUCLEON_R;
  const sign = useMemo(() => labelTexture([{ text: NAMES[what].many, size: 84, weight: 700, color: "#003260" }], { width: 512, height: 128 }), [what]);
  useEffect(() => () => sign.dispose(), [sign]);
  return (
    <group position={DISHES[what]} {...pick}>
      <group ref={ref}>
        <mesh position={[0, 0.004, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[DISH_R, DISH_R * 0.9, 0.008, 48]} />
          <meshStandardMaterial color="#f4f5f4" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.011, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[DISH_R - 0.002, 0.004, 12, 64]} />
          <meshStandardMaterial color={COLORS[what]} roughness={0.5} />
        </mesh>
        {HEAP.map(([x, y, z], i) => (
          <mesh key={i} geometry={kit.geometry[what]} material={kit.material[what]} position={[x * r * 2.1, 0.009 + r + y * r * 2, z * r * 2.1]} rotation={[0.4, -Math.PI / 2 + i * 0.3, 0]} castShadow />
        ))}
      </group>
      <group position={[0, 0.013, DISH_R + 0.022]} rotation={[-0.75, 0, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.112, 0.03, 0.003]} />
          <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0, 0.0017]}>
          <planeGeometry args={[0.108, 0.027]} />
          <meshBasicMaterial map={sign} />
        </mesh>
      </group>
      {/* A generous, invisible hit area. */}
      <mesh position={[0, 0.03, 0.01]}>
        <boxGeometry args={[0.13, 0.07, 0.15]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
