import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { TANK_AT } from "@/app/ui/labs/guided/things";
import { Carried } from "@/app/ui/labs/shell/hologram/carried";
import { ballGrip, heldBy } from "@/app/ui/labs/shell/hologram/grips";
import { hands } from "@/app/ui/labs/shell/hologram/hands";
import { HologramPad, padPlaces } from "@/app/ui/labs/shell/hologram/pad";
import { PROJECTOR } from "@/app/ui/labs/shell/hologram/places";
import { HologramTable } from "@/app/ui/labs/shell/hologram/table";
import { turnWithTable, turntable } from "@/app/ui/labs/shell/hologram/turntable";
import { HologramSpace, useWorkspace } from "@/app/ui/labs/shell/hologram/workspace";
import { Body } from "./body";
import { Dissect, type DissectProps } from "./dissect";
import { INFO, TRAYS, type Sys } from "./content";
import { Heart } from "./heart";
import { boxOf, lookOf, type Look, type Model, type Part } from "./model";

const AT: [number, number, number] = [TANK_AT.x, TANK_AT.y, TANK_AT.z - PROJECTOR.z];
const AT_LOW: [number, number, number] = [AT[0], 0.255, AT[2]];
const AT_TABLE: [number, number, number] = [AT[0] - 0.045, 0.285, AT[2]];
export const FRAMES = { whole: { scale: 1.12, middle: 0.205 }, upper: { scale: 1.72, middle: 0.335 } } as const;
export type Frame = keyof typeof FRAMES;

export type Mode = "dissect" | "explore" | "build" | "heart" | "name";
export type SceneProps = {
  on: boolean;
  mode: Mode;
  body: Model;
  heart: Model | null;
  close: Model | null;
  cadaver: Model | null;
  dissect: Omit<DissectProps, "body">;
  explore: { on: ReadonlySet<Sys>; skin: boolean; picked: string | null; alone: boolean; frame: Frame; pick: (p: Part) => void; hover: (p: Part | null) => void };
  build: { placed: readonly string[]; tray: number; try: (key: string, right: boolean) => boolean };
  beat: { inside: boolean; words: boolean };
  pin: { part: string; done: boolean } | null;
};

export function AnatomyScene(p: SceneProps) {
  const { mode, body } = p;
  return (
    <HologramTable on={p.on && mode !== "dissect"} pickId="table" live={hands.live}>
      {mode === "dissect" && p.cadaver && <Dissect key={p.dissect.region.file} model={p.close} body={p.cadaver} at={AT_TABLE} {...p.dissect} />}
      {mode === "explore" && <Explore body={body} {...p.explore} />}
      {mode === "build" && <Build body={body} {...p.build} />}
      {mode === "heart" && p.heart && <Heart model={p.heart} inside={p.beat.inside} words={p.beat.words} />}
      {mode === "name" && p.pin && <Pin body={body} {...p.pin} />}
    </HologramTable>
  );
}

function Explore({ body, on, skin, picked, alone, frame, pick, hover }: { body: Model } & SceneProps["explore"]) {
  const same = (x: Part) => picked !== null && (x.key ?? x.name) === picked;
  const look = (x: Part): Look => {
    if (x.sys === "skin") return skin ? "skin" : "hidden";
    if (same(x)) return "lit";
    if (!on.has(x.sys)) return "hidden";
    return alone && picked ? "ghost" : "solid";
  };
  return <Body model={body} look={look} onPick={pick} onHover={hover} at={AT_LOW} {...FRAMES[frame]} />;
}

const CONTEXT = new Set(["skull", "mandible", "ribs", "cartilage", "sternum", "spine", "pelvis", "sacrum", "clavicle", "scapula"]);
const spun = new THREE.Quaternion(), tip = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
function Build({ body, placed, tray, try: attempt }: { body: Model } & SceneProps["build"]) {
  const { scale, middle } = FRAMES.upper;
  const now = TRAYS[tray] ?? [];
  const waiting = now.filter((k) => !placed.includes(k));
  /** The middle of an organ, in the room, as the table is turned now. */
  const placeOf = (key: string) => {
    const c = boxOf(body, body.parts.filter((x) => x.key === key).map((x) => x.id)).getCenter(new THREE.Vector3());
    c.y -= middle;
    tip.setFromAxisAngle(X, turntable.tilt).multiply(spun.setFromAxisAngle(Y, turntable.yaw));
    return c.multiplyScalar(scale).applyQuaternion(tip).add(new THREE.Vector3(AT_LOW[0], AT_LOW[1], TANK_AT.z));
  };
  const work = useWorkspace({
    at: TANK_AT,
    reach: 0.3,
    locked: true,
    change: (key) => {
      const from = hands.dropped?.at;
      if (!from) return false;
      // Depth can't be aimed with a mouse, so only across and up count.
      const off = (k: string) => { const c = placeOf(k); return Math.hypot(c.x - from.x, c.y - from.y); };
      return attempt(key, off(key) < 0.06);
    },
  });
  const look = (x: Part): Look => {
    if (x.sys === "skin") return "skin";
    if (x.key && placed.includes(x.key)) return "solid";
    return x.key && CONTEXT.has(x.key) ? "ghost" : "hidden";
  };
  const places = padPlaces(now.length);
  return (
    <>
      <Body model={body} look={look} at={AT_LOW} scale={scale} middle={middle} />
      <HologramSpace at={TANK_AT} reach={0.27} work={work} />
      {now.map((key, i) => waiting.includes(key) && (
        <group key={key}>
          <HologramPad name={INFO[key].name.toLowerCase()} pickId={key} what={key} at={places[i]} color="#59c8ff" onHold={work.pad}>
            <group position={[0, 0.04, 0]}><Organ body={body} name={key} fit={0.07} /></group>
          </HologramPad>
          <Carried what={key} pad={places[i]} grip={heldBy(ballGrip(0.034))}><Organ body={body} name={key} scale={scale} /></Carried>
        </group>
      ))}
    </>
  );
}

/** One organ by itself, its middle at 0. `fit`: how big across. */
function Organ({ body, name, scale, fit }: { body: Model; name: string; scale?: number; fit?: number }) {
  const parts = body.parts.filter((x) => x.key === name);
  const box = boxOf(body, parts.map((x) => x.id)), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const k = scale ?? (fit ?? 0.07) / Math.max(size.x, size.y, size.z);
  return <group scale={k}><group position={[-c.x, -c.y, -c.z]}>{parts.map((x) => <mesh key={x.id} geometry={body.geo.get(x.id)} material={lookOf("solid", x.sys)} raycast={() => null} />)}</group></group>;
}

/** One part lit in a faint body, with a pin standing out of it. */
function Pin({ body, part, done }: { body: Model; part: string; done: boolean }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock, camera }) => {
    if (!ring.current) return;
    ring.current.quaternion.copy(camera.quaternion);
    ring.current.scale.setScalar(1 + 0.08 * Math.sin(clock.elapsedTime * 3));
  });
  const mine = body.parts.filter((x) => x.key === part);
  const low = boxOf(body, mine.map((x) => x.id)).getCenter(new THREE.Vector3()).y < 0.2;
  const sys = mine[0].sys;
  const look = (x: Part): Look => (x.key === part ? "lit" : x.sys === "skin" ? "skin" : x.sys === "bone" || (sys !== "bone" && x.sys === sys && x.key) ? "ghost" : "hidden");
  const frame = FRAMES[low ? "whole" : "upper"];
  const b = body.geo.get(mine[mine.length - 1].id)!.boundingBox!, c = b.getCenter(new THREE.Vector3());
  return (
    <>
      <Body model={body} look={look} at={AT_LOW} {...frame} />
      <Spun>
        <group position={[c.x * frame.scale, (c.y - frame.middle) * frame.scale, c.z * frame.scale]}>
          <mesh ref={ring} renderOrder={6} raycast={() => null}><ringGeometry args={[0.02, 0.0235, 40]} /><meshBasicMaterial color={done ? "#6fe9ab" : "#ffc24a"} depthTest={false} transparent toneMapped={false} /></mesh>
        </group>
      </Spun>
    </>
  );
}
function Spun({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => g.current && turnWithTable(g.current));
  return <group ref={g} position={AT_LOW}>{children}</group>;
}
