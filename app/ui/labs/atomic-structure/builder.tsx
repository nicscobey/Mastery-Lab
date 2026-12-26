"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ELEMENTS, NAMES, PARTICLES, chargeOf, massNumber, signed, type Particle } from "@/lib/labs/atomic-structure/atoms";
import type { Bench } from "@/lib/labs/atomic-structure/model";
import { haloMaterial, useMade } from "../shell/hologram/light";
import { Readouts } from "../shell/hologram/readouts";
import { HologramTable, PROJECTOR } from "../shell/hologram/table";
import { usePick } from "../shell/pick";
import { grab } from "../shell/stage/grab";
import { AtomModel, COLORS, reducedMotion, shapeOf, useParticles, type ParticleKit } from "./atom-model";
import { emptyHands, hands } from "./held";
import { ATOM_AT, CATCH_R, ELECTRON_R, NUCLEON_R, PADS, PAD_IDS, PAD_R, READOUTS_AT, padTop } from "./places";

// The atom on the hologram table. Students work on it by hand: drag a
// particle from its pad into the light, drag one out of the atom to take it
// away, and drag the space around it to turn it. Clicking a pad adds one too,
// for a keyboard, a small screen or a shaky hand. The displays over the atom
// say what it is, and in gold what the last particle changed.

export type Off = readonly ("mass" | "name" | "charge")[];
/** One particle in or out; says whether it happened. */
export type Change = (what: Particle, by: 1 | -1) => boolean;

export function AtomBuilder({ bench, cloud, gold, off, on, locked, change }: { bench: Bench; cloud: boolean; gold: boolean; off: Off; on: boolean; /** The atom can be turned, but nothing taken out. */ locked: boolean; change: Change }) {
  const kit = useParticles();
  const hold = useHold(change, locked);
  const d = displaysOf(bench, off);
  return (
    <HologramTable on={on} pickId="builder" live={hands.live}>
      {/* The table's middle is the projector; the atom's places are the room's. */}
      <AtomModel counts={bench.counts} kit={kit} cloud={cloud} gold={gold} />
      {/* The space the atom is in: a press here takes hold of a particle, or of the whole atom. */}
      <mesh position={[ATOM_AT.x, ATOM_AT.y, 0]} onPointerDown={hold.atom} onPointerOver={hold.over} onPointerMove={hold.over} onPointerOut={hold.out} onClick={(e) => e.stopPropagation()}>
        <sphereGeometry args={[CATCH_R - 0.02, 20, 14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <group position={[0, 0, -PROJECTOR.z]}>
        <Readouts
          at={READOUTS_AT}
          shown={[
            { title: "Mass", w: 0.17, value: d.mass && `${d.mass.value} amu`, change: d.mass?.change },
            { title: "Element", w: 0.25, value: d.name && d.name.value, change: d.name?.change },
            { title: "Charge", w: 0.13, value: d.charge && d.charge.value, change: d.charge?.change },
          ]}
        />
        {PARTICLES.map((what) => (
          <Pad key={what} what={what} kit={kit} onHold={hold.pad} />
        ))}
      </group>
    </HologramTable>
  );
}

// ---------------------------------------------------------------- by hand

/** How far the pointer moves (px) before a press is a drag. */
const DRAG = 7;

function useHold(change: Change, locked: boolean) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const latest = useRef({ change, locked });
  useEffect(() => {
    latest.current = { change, locked };
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stop.current?.();
      emptyHands();
    },
    [],
  );
  return useMemo(() => {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane();
    const facing = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    /** Follows the pointer until it's let go. */
    const follow = (e: PointerEvent, move: (e: PointerEvent, far: number) => void, end: (done: boolean) => void) => {
      stop.current?.();
      grab.on = true;
      const { pointerId: id, clientX: x0, clientY: y0 } = e;
      const onMove = (m: PointerEvent) => m.pointerId === id && move(m, Math.hypot(m.clientX - x0, m.clientY - y0));
      const finish = (done: boolean) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onBlur);
        stop.current = null;
        grab.on = false;
        document.body.style.cursor = "";
        end(done);
      };
      const onUp = (u: PointerEvent) => u.pointerId === id && finish(true);
      const onCancel = (u: PointerEvent) => u.pointerId === id && finish(false);
      const onBlur = () => finish(false);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onBlur);
      stop.current = () => finish(false);
    };
    const carry = (e: PointerEvent, what: Particle, index: number | null, from: THREE.Vector3) => {
      const touch = e.pointerType !== "mouse";
      const held = { what, index, at: from.clone(), moved: false };
      hands.held = held;
      follow(
        e,
        (m, far) => {
          if (!held.moved && far < DRAG) return;
          held.moved = true;
          document.body.style.cursor = "grabbing";
          const box = dom.getBoundingClientRect();
          // Under a finger it couldn't be seen, so it rides a little above.
          ndc.set(((m.clientX - box.left) / box.width) * 2 - 1, 1 - ((m.clientY - (touch ? 34 : 0) - box.top) / box.height) * 2);
          ray.setFromCamera(ndc, camera);
          plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(facing).negate(), ATOM_AT);
          ray.ray.intersectPlane(plane, held.at);
          held.at.y = Math.max(0.015, held.at.y);
          hands.over = held.at.distanceTo(ATOM_AT) < CATCH_R;
        },
        (done) => {
          const { over } = hands;
          hands.held = null;
          hands.over = false;
          if (!held.moved) return;
          const at = held.at.clone();
          if (index === null) {
            hands.dropped = { what, at };
            if (!done || !over || !latest.current.change(what, 1)) {
              hands.dropped = null;
              hands.returned = { what, at };
            }
          } else if (done && !over) {
            hands.pulled = { what, index, at };
            if (!latest.current.change(what, -1)) hands.pulled = null;
          }
        },
      );
    };
    const turnIt = (e: PointerEvent) => {
      const { spin } = hands;
      let last = { x: e.clientX, y: e.clientY, t: performance.now() };
      spin.holding = true;
      spin.vYaw = 0;
      follow(
        e,
        (m) => {
          const t = performance.now();
          const dx = (m.clientX - last.x) * 0.011;
          spin.yaw += dx;
          spin.pitch = THREE.MathUtils.clamp(spin.pitch + (m.clientY - last.y) * 0.008, -0.9, 0.9);
          spin.vYaw = THREE.MathUtils.clamp(dx / Math.max(0.008, (t - last.t) / 1000), -6, 6);
          last = { x: m.clientX, y: m.clientY, t };
        },
        () => {
          spin.holding = false;
          if (performance.now() - last.t > 90) spin.vYaw = 0;
        },
      );
    };
    const reach = (e: PointerEvent) => (e.pointerType === "mouse" ? 15 : 26);
    return {
      pad: (e: ThreeEvent<PointerEvent>, what: Particle) => {
        if (e.button !== 0) return;
        carry(e.nativeEvent, what, null, padTop(what));
      },
      atom: (e: ThreeEvent<PointerEvent>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const n = e.nativeEvent;
        const hit = latest.current.locked ? null : hands.nearest?.(n.clientX, n.clientY, reach(n));
        if (hit) carry(n, hit.what, hit.index, hit.at);
        else turnIt(n);
      },
      over: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (!grab.on) document.body.style.cursor = "grab";
      },
      out: () => {
        if (!grab.on) document.body.style.cursor = "";
      },
    };
  }, [camera, dom]);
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

// ---------------------------------------------------------------- the pads

/** Particles floating over a pad: a loose cluster, its places in ball radii. */
const CLUSTER: [number, number, number][] = [[0, 0, 0], [2.1, 0.5, 0.3], [-2, 0.4, 0.5], [0.4, 0.3, 2.1], [-0.5, 0.6, -2], [0.6, 2.1, 0.4], [-1.4, 2, -0.9]];
const spot = new THREE.Matrix4();

function nameTexture(what: Particle) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 112;
  const ctx = c.getContext("2d")!;
  ctx.font = "700 76px ui-sans-serif, system-ui, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e6f8ff";
  ctx.fillText(NAMES[what].many, 256, 58);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function Pad({ what, kit, onHold }: { what: Particle; kit: ParticleKit; onHold: (e: ThreeEvent<PointerEvent>, what: Particle) => void }) {
  const plate = useRef<THREE.Group>(null);
  const cluster = useRef<THREE.InstancedMesh>(null);
  const still = useMemo(() => reducedMotion(), []);
  const pick = usePick(PAD_IDS[what], plate);
  const made = useMade(() => {
    const map = nameTexture(what);
    return {
      map,
      name: new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
      ring: new THREE.RingGeometry(PAD_R - 0.013, PAD_R + 0.005, 64),
      ringM: haloMaterial(COLORS[what], PAD_R - 0.013, PAD_R + 0.005, 1.3),
      plate: new THREE.CylinderGeometry(PAD_R + 0.004, PAD_R + 0.008, 0.007, 48),
      plateM: new THREE.MeshStandardMaterial({ color: "#0c131b", roughness: 0.4, metalness: 0.5 }),
    };
  });
  const r = what === "e" ? ELECTRON_R : NUCLEON_R;
  useEffect(() => {
    const m = cluster.current;
    if (!m) return;
    const c = new THREE.Color(COLORS[what]);
    CLUSTER.forEach(([x, y, z], i) => {
      m.setMatrixAt(i, spot.makeTranslation(x * r, y * r, z * r));
      m.setColorAt(i, c);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [what, r]);
  useFrame(({ clock }) => {
    const m = cluster.current;
    if (!m || still) return;
    m.rotation.y = clock.elapsedTime * 0.35;
    m.position.y = 0.036 + Math.sin(clock.elapsedTime * 1.3 + PADS[what].x * 9) * 0.004;
  });
  return (
    <group position={PADS[what]} {...pick} onPointerDown={(e: ThreeEvent<PointerEvent>) => (e.stopPropagation(), onHold(e, what))}>
      <group ref={plate}>
        <mesh geometry={made.plate} material={made.plateM} position={[0, 0.0035, 0]} />
        {/* A generous, invisible place to press (and its label goes over it, not over the particles). */}
        <mesh position={[0, 0.035, 0.012]}>
          <boxGeometry args={[0.155, 0.08, 0.165]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
      <mesh geometry={made.ring} material={made.ringM} position={[0, 0.0078, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} raycast={() => null} />
      <instancedMesh
        ref={(m) => {
          if (m && !m.instanceColor) m.setColorAt(0, new THREE.Color(COLORS[what]));
          cluster.current = m;
        }}
        args={[shapeOf(kit, what), kit[what], CLUSTER.length]}
        position={[0, 0.036, 0]}
        frustumCulled={false}
        raycast={() => null}
      />
      <mesh material={made.name} position={[0, 0.004, PAD_R + 0.03]} rotation={[-1.05, 0, 0]} renderOrder={2} raycast={() => null}>
        <planeGeometry args={[0.15, 0.033]} />
      </mesh>
    </group>
  );
}
