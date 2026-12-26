"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { bondType, facingOf, isPolar, moleculeOf, puller, shapeOf, shapeOfMolecule, strongestForce, ELEMENTS, type El } from "@/lib/labs/molecules/chem";
import type { Bench } from "@/lib/labs/molecules/model";
import type { OffDisplay } from "@/lib/labs/molecules/steps";
import type { Orbit } from "../shell/camera-rig";
import { usePick } from "../shell/pick";
import { useMaterial } from "../shell/stage/materials";
import { labelTexture } from "../shell/stage/textures";
import { COLORS, DISH_R, FRONT_Z, MODEL_AT, PLATE_X, SWITCH_AT, VIEWER, dishX, outerR } from "./places";
import { BondModel, OneMolecule, PairModel, ShapeModel, type Turned } from "./models";
import { Ball, LonePair } from "./parts";
import { RoundedBox } from "../shell/stage/rounded-box";

// The molecule viewer: a wide window the model floats in, with a charged
// plate at each side for the electric field, and three displays under it
// that say what's in the window. On the bench in front are the dishes of
// parts, or the switch, whichever this part of the lab uses.

export type Off = readonly OffDisplay[];
export const ATOM_DISH = "atoms";
export const PAIR_DISH = "pairs";

export function MoleculeBench({
  bench,
  off,
  dishes,
  turned,
  orbit,
  temp,
  signs,
  drawing,
}: {
  bench: Bench;
  off: Off;
  /** The atoms to swap in, while a bond is in the window. */
  dishes: readonly El[];
  turned: React.RefObject<Turned>;
  orbit: React.RefObject<Orbit>;
  temp: number | null;
  /** δ+ and δ− are shown. */
  signs: boolean;
  /** The bonds can be clicked, to draw arrows. */
  drawing: boolean;
}) {
  const { stage } = bench;
  return (
    <>
      <Viewer bench={bench} off={off} temp={temp} field={stage.kind === "molecule" && stage.field} />
      <group position={MODEL_AT}>
        {stage.kind === "shape" && <ShapeModel domains={stage.domains} turned={turned} />}
        {stage.kind === "bond" && <BondModel left={stage.left} right={stage.right} signs={signs} />}
        {stage.kind === "molecule" && <OneMolecule key={stage.id} id={stage.id} arrows={stage.arrows} field={stage.field} signs={signs} clickable={drawing} turned={turned} />}
        {stage.kind === "pair" && <PairModel key={stage.id} id={stage.id} turn={stage.turn} heated={stage.heated} temp={temp} />}
      </group>
      {(stage.kind === "shape" || stage.kind === "molecule") && <DragToTurn turned={turned} orbit={orbit} />}
      {stage.kind === "shape" && (
        <>
          <Dish id={ATOM_DISH} label="atoms" x={dishX(0, 2)}>
            {[[-0.021, 0.02], [0.021, 0.02], [0, -0.018]].map(([x, z]) => (
              <group key={x} position={[x, 0.008 + outerR(null) * 0.8, z]} scale={0.8}>
                <Ball el={null} r={outerR(null)} />
              </group>
            ))}
          </Dish>
          <Dish id={PAIR_DISH} label="lone pairs" x={dishX(1, 2)}>
            {[-0.02, 0.02].map((x) => (
              <group key={x} position={[x, -0.004, 0]} scale={0.8}>
                <LonePair from={0.02} />
              </group>
            ))}
          </Dish>
        </>
      )}
      {stage.kind === "bond" &&
        dishes.map((el, i) => (
          <Dish key={el} id={el} label={ELEMENTS[el].name} x={dishX(i, dishes.length)}>
            <group position={[0, 0.008 + outerR(el) * 1.15, 0]} scale={1.15}>
              <Ball el={el} r={outerR(el)} />
            </group>
          </Dish>
        ))}
      {(stage.kind === "molecule" || (stage.kind === "pair" && moleculeOf(stage.id).boils !== undefined)) && <Switch label={stage.kind === "pair" ? "warmer" : "field"} on={stage.kind === "molecule" ? stage.field : temp !== null || stage.heated} />}
    </>
  );
}

// ---------------------------------------------------------------- the viewer

function Viewer({ bench, off, temp, field }: { bench: Bench; off: Off; temp: number | null; field: boolean }) {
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
        {/* The window's back: mid blue, so white, black and colored balls all stand out from it. */}
        <mesh position={[0, w.middleY, -0.03]} castShadow receiveShadow>
          <boxGeometry args={[w.w, w.h, 0.008]} />
          <meshStandardMaterial color="#6d8cae" roughness={0.95} />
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
        <Displays bench={bench} off={off} temp={temp} />
      </group>
      {bench.stage.kind === "molecule" && (
        <>
          <Plate side={-1} on={field} />
          <Plate side={1} on={field} />
        </>
      )}
    </group>
  );
}

/** A charged plate: + on the left, − on the right. Gray until the field is on. */
function Plate({ side, on }: { side: -1 | 1; on: boolean }) {
  const sign = side === -1 ? "+" : "−";
  const color = side === -1 ? "#2f6fe0" : "#d0342c";
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 960;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = on ? color : "#aab4bf";
    ctx.fillRect(0, 0, 96, 960);
    ctx.fillStyle = on ? "#ffffff" : "#e3e8ed";
    ctx.font = "700 110px ui-sans-serif, system-ui, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 5; i += 1) ctx.fillText(sign, 48, 110 + i * 186);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [on, color, sign]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <group position={[side * PLATE_X, VIEWER.window.middleY, 0.045]}>
      <mesh castShadow>
        <boxGeometry args={[0.026, 0.27, 0.012]} />
        <meshStandardMaterial color={on ? color : "#aab4bf"} roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.0065]}>
        <planeGeometry args={[0.026, 0.268]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- the displays

export type Shown = { title: string; value: string | null; change?: string | null };
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
export const degrees = (n: number) => `${String(Math.round(n)).replace("-", "−")} °C`;
export const COLD = -200;

/** What each display says about what's in the window. A null value: it's switched off, because it's the question. */
export function displaysOf(bench: Bench, off: Off, temp: number | null): [Shown, Shown, Shown] {
  const { stage: s, last } = bench;
  const unless = (d: OffDisplay, value: string) => (off.includes(d) ? null : value);
  if (s.kind === "shape") {
    const made = shapeOf(s.domains);
    return [
      { title: "Electron domains", value: unless("domains", String(s.domains.atoms + s.domains.pairs)), change: last && signed(last.by) },
      { title: "Shape", value: unless("shape", made?.shape ?? (s.domains.atoms + s.domains.pairs === 0 ? "no domains yet" : "needs two atoms")) },
      { title: "Bond angle", value: unless("angle", made?.angle ?? "none") },
    ];
  }
  if (s.kind === "bond") {
    const strong = puller(s.left, s.right);
    const share = strong === null ? "shared equally" : bondType(s.left, s.right) === "ionic" ? `taken by ${strong}` : `closer to ${strong}`;
    return [
      { title: `EN of ${s.left}`, value: unless("en", ELEMENTS[s.left].en.toFixed(2)) },
      { title: "Shared electrons", value: unless("share", strong === null && s.left !== s.right ? "shared almost equally" : share) },
      { title: `EN of ${s.right}`, value: unless("en", ELEMENTS[s.right].en.toFixed(2)) },
    ];
  }
  const m = moleculeOf(s.id);
  if (s.kind === "molecule")
    return [
      { title: "Molecule", value: m.formula },
      { title: "Shape", value: unless("shape", shapeOfMolecule(m).shape) },
      { title: "In the field", value: !s.field ? "field off" : isPolar(m) ? "it turns" : "no turn" },
    ];
  const facing = facingOf(m, s.turn);
  const held = facing === "opposite" || facing === "none";
  return [
    { title: "Temperature", value: temp !== null ? degrees(temp) : s.heated ? degrees(m.boils!) : m.boils === undefined ? "cold" : degrees(COLD) },
    { title: "The two molecules", value: s.heated ? "came apart" : temp !== null ? "warming" : held ? "attract" : facing === "alike" ? "push apart" : "barely attract" },
    { title: "Strongest force", value: unless("force", held ? strongestForce(m).replace("London dispersion", "London") : "turn one first") },
  ];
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

function Displays({ bench, off, temp }: { bench: Bench; off: Off; temp: number | null }) {
  const { panel, base } = VIEWER;
  const says = JSON.stringify(displaysOf(bench, off, temp));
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

// ---------------------------------------------------------------- turning the model by hand

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const by = new THREE.Quaternion();

/** Dragging inside the window turns the model instead of looking around the room. */
function DragToTurn({ turned, orbit }: { turned: React.RefObject<Turned>; orbit: React.RefObject<Orbit> }) {
  const from = useRef<{ x: number; y: number; orbit: Orbit } | null>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const f = from.current;
      if (!f) return;
      const t = turned.current;
      t.q.premultiply(by.setFromAxisAngle(Y, (e.clientX - f.x) * 0.01)).premultiply(by.setFromAxisAngle(X, (e.clientY - f.y) * 0.01));
      f.x = e.clientX;
      f.y = e.clientY;
      Object.assign(orbit.current, f.orbit);
    };
    const up = () => {
      from.current = null;
      turned.current?.letGo();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [turned, orbit]);
  // The room's own drag hears the same moves: whatever it did is put back before the camera reads it.
  useFrame(() => {
    if (from.current) Object.assign(orbit.current, from.current.orbit);
  });
  const { window: w } = VIEWER;
  return (
    <mesh
      position={[VIEWER.x, w.middleY, VIEWER.z - 0.02]}
      onPointerDown={(e: ThreeEvent<PointerEvent>) => {
        from.current = { x: e.clientX, y: e.clientY, orbit: { ...orbit.current } };
        turned.current.grab();
      }}
      onPointerOver={() => (document.body.style.cursor = "grab")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <planeGeometry args={[w.w, w.h]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

// ---------------------------------------------------------------- on the bench in front

function Label({ text, width = 0.1 }: { text: string; width?: number }) {
  const sign = useMemo(() => labelTexture([{ text, size: 84, weight: 700, color: "#003260" }], { width: 512, height: 128 }), [text]);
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

function Dish({ id, label, x, children }: { id: string; label: string; x: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(id, ref);
  const rim = id in COLORS ? COLORS[id as El] : "#5d7186";
  return (
    <group position={[x, 0, FRONT_Z]} {...pick}>
      <group ref={ref}>
        <mesh position={[0, 0.004, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[DISH_R, DISH_R * 0.9, 0.008, 48]} />
          <meshStandardMaterial color="#f4f5f4" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.011, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[DISH_R - 0.002, 0.004, 12, 64]} />
          <meshStandardMaterial color={rim} roughness={0.5} />
        </mesh>
        {children}
      </group>
      <group position={[0, 0.013, DISH_R + 0.02]}>
        <Label text={label} />
      </group>
      {/* A generous, invisible hit area. */}
      <mesh position={[0, 0.03, 0.01]}>
        <boxGeometry args={[0.115, 0.07, 0.14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/** One big switch: the electric field, or the warmer. */
function Switch({ label, on }: { label: string; on: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const lever = useRef<THREE.Group>(null);
  const pick = usePick("switch", ref);
  useFrame((_, dt) => {
    const l = lever.current;
    if (l) l.rotation.z += ((on ? -0.5 : 0.5) - l.rotation.z) * (1 - Math.exp(-Math.min(dt, 0.05) * 14));
  });
  return (
    <group position={SWITCH_AT} {...pick}>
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
