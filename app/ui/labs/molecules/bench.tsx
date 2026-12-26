"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { bondType, facingOf, isPolar, moleculeOf, puller, shapeOf, shapeOfMolecule, strongestForce, ELEMENTS, type El } from "@/lib/labs/molecules/chem";
import type { Action, Bench } from "@/lib/labs/molecules/model";
import type { OffDisplay } from "@/lib/labs/molecules/steps";
import type { Target } from "../guided/kit";
import { HotPlate, READOUTS_AT, TANK_AT, glows } from "../guided/things";
import { Carried } from "../shell/hologram/carried";
import { BASE_HOLD, ballGrip, heldBy } from "../shell/hologram/grips";
import { hands } from "../shell/hologram/hands";
import { PROJECTOR } from "../shell/hologram/places";
import { HologramPad, padPlaces, padTop } from "../shell/hologram/pad";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable } from "../shell/hologram/table";
import { HologramTank } from "../shell/hologram/tank";
import { HologramSpace, useWorkspace } from "../shell/hologram/workspace";
import { COLORS, MODEL_REACH, MODEL_SCALE, PLATE_X, outerR } from "./places";
import { BondModel, OneMolecule, PairModel, ShapeModel } from "./models";
import { Ball, LonePair } from "./parts";
import { RoundedBox } from "../shell/stage/rounded-box";

// The molecule lab at the hologram table (docs/labs/hologram-table.md): the
// model floats in the light and turns with the table, with a charged plate
// at each side for the electric field and the displays over it. The pads
// hold parts to drag in, or the switch, whichever this part of the lab uses.

export type Off = readonly OffDisplay[];
export const ATOM_PAD = "atoms";
export const PAIR_PAD = "pairs";
const NO_ATOMS: readonly El[] = [];

/** What's on the pads. `atoms`: the ones to swap in, while a bond is in the light. */
function padsFor({ stage }: Bench, atoms: readonly El[]): string[] {
  if (stage.kind === "shape") return [ATOM_PAD, PAIR_PAD];
  if (stage.kind === "bond") return [...atoms];
  if (stage.kind === "pair" && moleculeOf(stage.id).boils === undefined) return [];
  return ["switch"];
}
/** Where each pad is, for Salty to point at and the marker to stand over. */
export function targetsFor(bench: Bench, atoms: readonly El[]): Record<string, Target> {
  const ids = padsFor(bench, atoms);
  const places = padPlaces(ids.length);
  return Object.fromEntries(ids.map((id, i) => [id, { at: places[i] }]));
}

export function MoleculeScene({
  bench,
  off,
  atoms = NO_ATOMS,
  temp,
  signs,
  drawing,
  locked,
  on,
  act,
  onWarm,
}: {
  bench: Bench;
  off: Off;
  atoms?: readonly El[];
  /** °C, while a pair is being warmed. */
  temp: number | null;
  /** δ+ and δ− are shown. */
  signs: boolean;
  /** The bonds can be clicked, to draw arrows. */
  drawing: boolean;
  /** A card is asking about it: turn it, but take nothing off. */
  locked: boolean;
  /** The lab has started. */
  on: boolean;
  act: (a: Action) => boolean;
  onWarm: () => void;
}) {
  const { stage } = bench;
  const pads = targetsFor(bench, atoms);
  const work = useWorkspace({
    at: TANK_AT,
    reach: MODEL_REACH,
    locked: locked || stage.kind !== "shape",
    change: (what, by) => {
      if (what === ATOM_PAD || what === PAIR_PAD) return act({ type: by > 0 ? "add" : "remove", what });
      if (what !== "switch") return act({ type: "swap", to: what as El });
      if (stage.kind === "molecule") return act({ type: "field", on: !stage.field });
      onWarm();
      return true;
    },
  });
  const shown = displaysOf(bench, off, temp);
  const widths = stage.kind === "shape" ? [0.2, 0.26, 0.17] : stage.kind === "bond" ? [0.15, 0.3, 0.15] : [0.18, 0.24, 0.2];
  return (
    <HologramTable on={on} pickId="viewer" live={hands.live}>
      <group position={[TANK_AT.x, TANK_AT.y, TANK_AT.z - PROJECTOR.z]}>
        {(stage.kind === "shape" || stage.kind === "bond") && <HologramTank r={MODEL_REACH} tall={0.42} />}
        <group scale={MODEL_SCALE}>
          {stage.kind === "shape" && <ShapeModel domains={stage.domains} pads={{ atoms: padTop(pads[ATOM_PAD].at), pairs: padTop(pads[PAIR_PAD].at) }} />}
          {stage.kind === "bond" && <BondModel left={stage.left} right={stage.right} signs={signs} pad={pads[stage.right] && padTop(pads[stage.right].at)} />}
          {stage.kind === "molecule" && <OneMolecule key={stage.id} id={stage.id} arrows={stage.arrows} field={stage.field} signs={signs} clickable={drawing} />}
          {stage.kind === "pair" && <PairModel key={stage.id} id={stage.id} turn={stage.turn} heated={stage.heated} temp={temp} />}
        </group>
        {stage.kind === "molecule" && (
          <>
            <Plate side={-1} on={stage.field} />
            <Plate side={1} on={stage.field} />
          </>
        )}
      </group>
      <HologramSpace at={TANK_AT} reach={MODEL_REACH} work={work} behind={stage.kind === "molecule" || stage.kind === "pair"} />
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts at={READOUTS_AT} shown={shown.map((d, i) => ({ ...d, w: widths[i] }))} />
      </group>
      {Object.entries(pads).map(([id, { at }]) => (
        <Pad key={`${stage.kind} ${id} ${at.x.toFixed(3)}`} id={id} at={at} warmer={stage.kind === "pair"} on={stage.kind === "molecule" ? stage.field : stage.kind === "pair" && (stage.heated || temp !== null)} onHold={work.pad} />
      ))}
    </HologramTable>
  );
}

const SWITCH_HOLD = heldBy(BASE_HOLD);
/** About how big a lone pair is to hold. */
const PAIR_R = 0.034;
function Pad({ id, at, warmer, on, onHold }: { id: string; at: THREE.Vector3; warmer: boolean; on: boolean; onHold: (e: ThreeEvent<PointerEvent>, what: string, at: THREE.Vector3) => void }) {
  const el = id in COLORS ? (id as El) : null;
  const name = id === ATOM_PAD ? "atoms" : id === PAIR_PAD ? "lone pairs" : el ? ELEMENTS[el].name : warmer ? "warmer" : "field";
  const things =
    id === "switch" ? (
      warmer ? (
        <HotPlate />
      ) : (
        <Lever on={on} />
      )
    ) : id === ATOM_PAD ? (
      [[-0.021, 0.016], [0.021, 0.016], [0, -0.02]].map(([x, z]) => (
        <group key={x} position={[x, 0.024, z]}>
          <Ball el={null} r={0.0185} />
        </group>
      ))
    ) : id === PAIR_PAD ? (
      [-0.02, 0.02].map((x) => (
        <group key={x} position={[x, -0.012, 0]}>
          <LonePair from={0.014} />
        </group>
      ))
    ) : (
      <group position={[0, 0.036, 0]}>
        <Ball el={el} r={outerR(el) * 1.2} />
      </group>
    );
  return (
    <>
      <HologramPad name={name} pickId={id} what={id} at={at} color={id === "switch" ? "#ffc24a" : "#59c8ff"} onHold={onHold}>
        {things}
      </HologramPad>
      <Carried what={id} pad={at} grip={id === "switch" ? SWITCH_HOLD : heldBy(ballGrip(id === PAIR_PAD ? PAIR_R : outerR(el) * MODEL_SCALE))}>
        <group scale={id === "switch" ? 1 : MODEL_SCALE}>
          {id === "switch" ? (
            things
          ) : id === PAIR_PAD ? (
            <group position={[0, -0.024, 0]}>
              <LonePair from={0} />
            </group>
          ) : (
            <Ball el={el} r={outerR(el)} />
          )}
        </group>
      </Carried>
    </>
  );
}

const PLATE = { w: 0.05, h: 0.36 };
/** A charged plate, standing beside the light: + on the left, − on the right. Dim until the field is on. It doesn't turn with the table. */
function Plate({ side, on }: { side: -1 | 1; on: boolean }) {
  const sign = side === -1 ? "+" : "−";
  const color = side === -1 ? "#3d83f5" : "#e5483f";
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 922;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = on ? color : "#24465a";
    ctx.globalAlpha = on ? 0.9 : 0.6;
    ctx.fillRect(0, 0, 128, 922);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = on ? "#ffffff" : "#6fa3bb";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 916);
    ctx.fillStyle = on ? "#ffffff" : "#9cc6d8";
    ctx.font = "700 130px ui-sans-serif, system-ui, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 5; i += 1) ctx.fillText(sign, 64, 105 + i * 180);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [on, color, sign]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh position={[side * PLATE_X, 0, 0]} rotation={[0, side * -0.45, 0]} renderOrder={3} raycast={() => null}>
      <planeGeometry args={[PLATE.w, PLATE.h]} />
      <meshBasicMaterial map={map} transparent side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** The field's switch. */
function Lever({ on }: { on: boolean }) {
  const lever = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const l = lever.current;
    if (l) l.rotation.z += ((on ? -0.5 : 0.5) - l.rotation.z) * (1 - Math.exp(-Math.min(dt, 0.05) * 14));
  });
  return (
    <>
      <RoundedBox args={[0.076, 0.022, 0.05]} radius={0.005} position={[0, 0.011, 0]}>
        <meshStandardMaterial {...glows("#e4e8ec")} roughness={0.5} />
      </RoundedBox>
      <group ref={lever} position={[0, 0.02, 0]} rotation={[0, 0, 0.5]}>
        <mesh position={[0, 0.017, 0]}>
          <cylinderGeometry args={[0.0045, 0.0045, 0.034, 16]} />
          <meshStandardMaterial {...glows("#8d99a5")} roughness={0.35} metalness={0.6} />
        </mesh>
        <mesh position={[0, 0.036, 0]}>
          <sphereGeometry args={[0.01, 24, 16]} />
          <meshStandardMaterial {...glows(on ? "#ffb020" : "#5b6672")} roughness={0.4} />
        </mesh>
      </group>
    </>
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
