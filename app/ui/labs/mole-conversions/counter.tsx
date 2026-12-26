"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { SUBSTANCES, molesOf, particlesOf, sci, three, type ParticleKind, type SubstanceId } from "@/lib/labs/mole-conversions/substances";
import { usePick } from "../shell/pick";
import { useMaterial } from "../shell/stage/materials";
import { COUNTER } from "./places";
import { RoundedBox } from "../shell/stage/rounded-box";

// The particle counter: a board that shows how many particles are in the
// boat. Each dot is about 10²² of them, and each white frame holds one mole,
// 60 dots. It isn't a real instrument, and Salty says so.

export const DOTS_PER_MOLE = 60;
const COLS = 10;
const ROWS = 6;

export type CounterShows = { of: SubstanceId; grams: number } | "empty" | "off";

const FONT = "ui-sans-serif, system-ui, Arial, sans-serif";
type Ctx = CanvasRenderingContext2D;

function ball(ctx: Ctx, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.35, color);
  g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

const RED = "#ef5350";
const WHITE = "#dfe7ef";
const GRAY = "#8d99a6";
const VIOLET = "#a97bea";
const GREEN = "#4fc46a";
/** One representative particle, drawn `r` in radius: each ball is an atom or ion. */
export function drawParticle(ctx: Ctx, of: SubstanceId, x: number, y: number, r: number) {
  const at = (dx: number, dy: number, size: number, color: string) => ball(ctx, x + dx * r, y + dy * r, size * r, color);
  switch (of) {
    case "al":
      return at(0, 0, 0.72, "#b9c4cf");
    case "cu":
      return at(0, 0, 0.72, "#d98247");
    case "nacl":
      at(-0.42, 0, 0.44, VIOLET);
      return at(0.36, 0, 0.6, GREEN);
    case "water":
      at(-0.52, 0.4, 0.36, WHITE);
      at(0.52, 0.4, 0.36, WHITE);
      return at(0, -0.12, 0.58, RED);
    case "nahco3":
      at(-0.62, 0.42, 0.36, VIOLET);
      at(0.05, -0.55, 0.36, RED);
      at(0.62, 0.38, 0.36, RED);
      at(-0.2, 0.32, 0.36, RED);
      at(0.86, 0.02, 0.2, WHITE);
      return at(0.18, 0, 0.32, GRAY);
    case "citric":
      for (const [dx, dy, s, c] of [[-0.62, 0, 0.32, GRAY], [-0.8, -0.42, 0.27, RED], [-0.74, 0.42, 0.27, RED], [0.62, 0, 0.32, GRAY], [0.8, -0.42, 0.27, RED], [0.74, 0.42, 0.27, RED], [0, 0.55, 0.32, GRAY], [0.3, 0.8, 0.25, RED], [-0.28, 0.82, 0.25, RED], [0, -0.55, 0.28, RED], [-0.32, 0.02, 0.3, GRAY], [0.32, 0.02, 0.3, GRAY]] as [number, number, number, string][]) at(dx, dy, s, c);
      return at(0, 0, 0.32, GRAY);
  }
}

/** The board's picture: drawn afresh each time what it shows changes. */
function counterTexture(shows: CounterShows) {
  const c = document.createElement("canvas");
  c.width = 2000;
  c.height = 1000;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#0c1c30";
  ctx.fillRect(0, 0, 2000, 1000);
  ctx.textBaseline = "middle";
  const off = shows === "off";
  const sample = typeof shows === "object" ? shows : null;
  const s = sample ? SUBSTANCES[sample.of] : null;
  const moles = sample && s ? molesOf(s, sample.grams) : 0;
  const dots = moles * DOTS_PER_MOLE;
  const cell = 88;
  const left = [70, 1050];
  const top = 110;
  left.forEach((x0, frame) => {
    ctx.strokeStyle = off ? "rgb(255 255 255 / 0.3)" : "#ffffff";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(x0, top, COLS * cell, ROWS * cell + 14, 22);
    ctx.stroke();
    ctx.fillStyle = off ? "rgb(255 255 255 / 0.45)" : "#ffffff";
    ctx.font = `700 58px ${FONT}`;
    ctx.textAlign = "left";
    ctx.fillText("1 mol", x0 + 8, 58);
    // How full this frame is, once something's in it.
    const part = Math.min(1, Math.max(0, moles - frame));
    if (part >= 0.9985) {
      ctx.fillStyle = "#ffcf6b";
      ctx.textAlign = "right";
      ctx.fillText("full ✓", x0 + COLS * cell - 8, 58);
    }
    for (let i = 0; i < DOTS_PER_MOLE; i += 1) {
      const x = x0 + (i % COLS) * cell + cell / 2;
      const y = top + 7 + Math.floor(i / COLS) * cell + cell / 2;
      // A dot that isn't all there is drawn part way across.
      const share = Math.min(1, Math.max(0, dots - frame * DOTS_PER_MOLE - i));
      if (share < 0.95) {
        ctx.fillStyle = "rgb(255 255 255 / 0.13)";
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      if (share > 0.04 && sample) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x - cell / 2, y - cell / 2, cell * (share > 0.95 ? 1 : share), cell);
        ctx.clip();
        drawParticle(ctx, sample.of, x, y, 37);
        ctx.restore();
      }
    }
  });
  const show = (x: number, w: number, title: string, value: string, size: number) => {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgb(184 245 196 / 0.85)";
    ctx.font = `600 52px ${FONT}`;
    ctx.fillText(title, x + w / 2, 742);
    ctx.fillStyle = "#b8f5c4";
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(value, x + w / 2, 838, w - 40);
  };
  ctx.fillStyle = "#1d2a22";
  ctx.fillRect(0, 700, 2000, 300);
  if (off) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgb(184 245 196 / 0.75)";
    ctx.font = `700 92px ${FONT}`;
    ctx.fillText("Counter off", 1000, 850);
  } else {
    const kind: ParticleKind | "particles" = s?.particles ?? "particles";
    show(0, 800, "Moles", `${three(moles)} mol`, 118);
    show(800, 1200, `Number of ${kind}`, sample && s ? sci(particlesOf(s, sample.grams)) : "0", 118);
    ctx.fillStyle = "rgb(184 245 196 / 0.25)";
    ctx.fillRect(800, 725, 4, 165);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `500 46px ${FONT}`;
    ctx.fillText(moles > 2 ? "More than 2 mol: the rest doesn’t fit on the board" : "Each dot stands for about 10²² particles", 1000, 945);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export function ParticleCounter({ shows }: { shows: CounterShows }) {
  const body = useRef<THREE.Group>(null);
  const pick = usePick("counter", body);
  const steel = useMaterial("brushedSteel");
  const says = JSON.stringify(shows);
  const picture = useMemo(() => counterTexture(JSON.parse(says) as CounterShows), [says]);
  useEffect(() => () => picture.dispose(), [picture]);
  const { w, h, x, y, z } = COUNTER;
  const foot = y - h / 2;
  return (
    <group position={[x, 0, z]} {...pick}>
      <group ref={body}>
        <RoundedBox args={[w + 0.024, h + 0.024, 0.024]} radius={0.01} position={[0, y, -0.0125]} castShadow receiveShadow>
          <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
        </RoundedBox>
      </group>
      <mesh position={[0, y, 0.0006]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={picture} toneMapped={false} />
      </mesh>
      {[-0.2, 0.2].map((dx) => (
        <mesh key={dx} position={[dx, foot / 2, -0.012]} material={steel} castShadow>
          <cylinderGeometry args={[0.007, 0.007, foot, 20]} />
        </mesh>
      ))}
      <RoundedBox args={[0.46, 0.012, 0.09]} radius={0.005} position={[0, 0.006, -0.012]} castShadow receiveShadow>
        <meshStandardMaterial color="#c9d0d7" roughness={0.45} metalness={0.3} />
      </RoundedBox>
    </group>
  );
}
