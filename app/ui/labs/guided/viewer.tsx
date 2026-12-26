"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { usePick } from "../shell/pick";
import { useMaterial } from "../shell/stage/materials";
import { labelTexture } from "../shell/stage/textures";
import { VIEWER } from "./places";
import { RoundedBox } from "../shell/stage/rounded-box";

// The viewer every guided lab has: a wide window that shows what's too small
// to see, and three displays under it that say what's in the window. And the
// small things that stand on the bench in front of it.

/** A display. A null value: it's switched off, because it's the question. */
export type Shown = { title: string; value: string | null; change?: string | null };

/** `back`: the window's back wall. `children` are placed from the viewer's own spot on the bench. */
export function Viewer({ shown, back = "#6d8cae", children }: { shown: readonly Shown[]; back?: string; children?: React.ReactNode }) {
  const body = useRef<THREE.Group>(null);
  const pick = usePick("viewer", body);
  const steel = useMaterial("brushedSteel");
  const { base, window: w } = VIEWER;
  const bar = 0.012;
  return (
    <group position={[VIEWER.x, 0, VIEWER.z]}>
      <group {...pick}>
        <group ref={body}>
          <RoundedBox args={[base.w, base.h, base.d]} radius={0.008} position={[0, base.h / 2, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
          </RoundedBox>
        </group>
        <mesh position={[0, w.middleY, -0.03]} castShadow receiveShadow>
          <boxGeometry args={[w.w, w.h, 0.008]} />
          <meshStandardMaterial color={back} roughness={0.95} />
        </mesh>
        {[-1, 1].map((k) => (
          <group key={k}>
            <mesh position={[(k * (w.w + bar)) / 2, w.middleY, -0.026]} material={steel} castShadow>
              <boxGeometry args={[bar, w.h + bar * 2, 0.03]} />
            </mesh>
            <mesh position={[0, w.middleY + (k * (w.h + bar)) / 2, -0.026]} material={steel} castShadow>
              <boxGeometry args={[w.w, bar, 0.03]} />
            </mesh>
          </group>
        ))}
        <Displays shown={shown} />
      </group>
      {children}
    </group>
  );
}

const COLUMNS = [
  { x: 0, w: 560 },
  { x: 560, w: 960 },
  { x: 1520, w: 560 },
];
function displayTexture(shown: readonly Shown[]) {
  const c = document.createElement("canvas");
  c.width = 2080;
  c.height = 340;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1d2a22";
  ctx.fillRect(0, 0, 2080, 340);
  const font = "ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  shown.forEach((d, i) => {
    const { x, w } = COLUMNS[i];
    ctx.fillStyle = "rgb(184 245 196 / 0.85)";
    ctx.font = `600 52px ${font}`;
    ctx.fillText(d.title, x + w / 2, 56, w - 40);
    ctx.fillStyle = d.value === null ? "rgb(184 245 196 / 0.45)" : "#b8f5c4";
    ctx.font = `700 ${d.value === null ? 76 : d.value.length > 11 ? 96 : 120}px ${font}`;
    ctx.fillText(d.value ?? "off", x + w / 2, d.change ? 170 : 200, w - 50);
    if (d.change && d.value !== null) {
      ctx.fillStyle = "#ffcf6b";
      ctx.font = `700 72px ${font}`;
      ctx.fillText(d.change, x + w / 2, 284);
    }
    if (i > 0) {
      ctx.fillStyle = "rgb(184 245 196 / 0.25)";
      ctx.fillRect(x, 30, 4, 280);
    }
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function Displays({ shown }: { shown: readonly Shown[] }) {
  const { panel, base } = VIEWER;
  const says = JSON.stringify(shown);
  const picture = useMemo(() => displayTexture(JSON.parse(says)), [says]);
  useEffect(() => () => picture.dispose(), [picture]);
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

// ---------------------------------------------------------------- on the bench in front

export function Label({ text, width = 0.1, size = 84 }: { text: string; width?: number; size?: number }) {
  const sign = useMemo(() => labelTexture([{ text, size, weight: 700, color: "#003260" }], { width: 512, height: 128 }), [text, size]);
  useEffect(() => () => sign.dispose(), [sign]);
  return (
    <group rotation={[-0.75, 0, 0]}>
      <mesh castShadow>
        <boxGeometry args={[width + 0.004, 0.029, 0.003]} />
        <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0, 0.0017]}>
        <planeGeometry args={[width, width / 4]} />
        <meshBasicMaterial map={sign} />
      </mesh>
    </group>
  );
}

/** One big switch, picked as "switch". */
export function Switch({ label, on, at }: { label: string; on: boolean; at: THREE.Vector3 }) {
  const ref = useRef<THREE.Group>(null);
  const lever = useRef<THREE.Group>(null);
  const pick = usePick("switch", ref);
  useFrame((_, dt) => {
    const l = lever.current;
    if (l) l.rotation.z += ((on ? -0.5 : 0.5) - l.rotation.z) * (1 - Math.exp(-Math.min(dt, 0.05) * 14));
  });
  return (
    <group position={at} {...pick}>
      <group ref={ref}>
        <RoundedBox args={[0.1, 0.03, 0.062]} radius={0.006} position={[0, 0.015, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#e4e8ec" roughness={0.5} />
        </RoundedBox>
        <group ref={lever} position={[0, 0.028, 0]} rotation={[0, 0, 0.5]}>
          <mesh position={[0, 0.02, 0]} castShadow>
            <cylinderGeometry args={[0.0055, 0.0055, 0.04, 16]} />
            <meshStandardMaterial color="#8d99a5" roughness={0.35} metalness={0.6} />
          </mesh>
          <mesh position={[0, 0.042, 0]} castShadow>
            <sphereGeometry args={[0.011, 24, 16]} />
            <meshStandardMaterial color={on ? "#e08a00" : "#3b4652"} roughness={0.4} />
          </mesh>
        </group>
        <mesh position={[0.036, 0.032, 0.016]}>
          <sphereGeometry args={[0.005, 16, 12]} />
          <meshBasicMaterial color={on ? "#ffb020" : "#5b6672"} toneMapped={false} />
        </mesh>
      </group>
      <group position={[0, 0.013, 0.05]}>
        <Label text={label} width={0.092} />
      </group>
      <mesh position={[0, 0.035, 0.005]}>
        <boxGeometry args={[0.12, 0.08, 0.11]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
