"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MOST, PARTICLES, shells, type Counts, type Particle } from "@/lib/labs/atomic-structure/atoms";
import { ballMaterial, globeMaterial, haloMaterial, setLight, useMade } from "../shell/hologram/light";
import { hands } from "./held";
import { ATOM_AT, ELECTRON_R, NUCLEON_R, NUCLEUS_SLOTS, SHELL_R, nucleusOrder, padTop } from "./places";

// The atom as a hologram: a packed nucleus, and its electrons on tilted
// rings (the shells) or as a cloud. All of it turns when it's dragged. One
// draw call for each kind of particle, however many there are. Each kind has
// its own color and its own mark (+ or −), so color is never the only sign.

export const COLORS: Record<Particle, string> = { p: "#ff5a4f", n: "#a9bac8", e: "#3f9bff" };
const GOLD = "#ffb52e";
/** Room for particles on their way back to a pad. */
const SPARE = 8;

/** The balls' shapes and materials, shared by the atom and the pads. */
export function useParticles() {
  return useMade(() => ({
    nucleon: new THREE.SphereGeometry(NUCLEON_R, 24, 16),
    electron: new THREE.SphereGeometry(ELECTRON_R, 24, 16),
    p: ballMaterial("+"),
    n: ballMaterial(null),
    e: ballMaterial("−"),
  }));
}
export type ParticleKit = ReturnType<typeof useParticles>;
export const shapeOf = (kit: ParticleKit, what: Particle) => (what === "e" ? kit.electron : kit.nucleon);

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How each shell's ring is tipped: toward the student enough to count, and each a little differently, so the atom has depth. */
const TIPS = [
  [-0.85, 0.42],
  [-0.85, -0.38],
  [-0.78, 0.36],
  [-0.78, -0.32],
].map(([x, y]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, "YXZ")));

type Ghost = { what: Particle; at: THREE.Vector3; scale: number };
const m4 = new THREE.Matrix4();
const v = new THREE.Vector3();
const w = new THREE.Vector3();
const q = new THREE.Quaternion();
const scale = new THREE.Vector3();
const color = new THREE.Color();
const noTurn = new THREE.Quaternion();

export function AtomModel({ counts, kit, cloud, gold }: { counts: Counts; kit: ParticleKit; cloud: boolean; /** The outermost electrons glow. */ gold: boolean }) {
  const still = useMemo(() => reducedMotion(), []);
  const order = useMemo(() => nucleusOrder(counts.p, counts.n), [counts.p, counts.n]);
  const inShells = useMemo(() => shells(counts.e), [counts.e]);
  /** Where each electron sits: its shell and its place on it. */
  const seats = useMemo(() => inShells.flatMap((m, shell) => Array.from({ length: m }, (_, i) => ({ shell, turn: (i / m) * Math.PI * 2 }))), [inShells]);
  const turning = useRef<THREE.Group>(null);
  const balls = useRef<Record<Particle, THREE.InstancedMesh | null>>({ p: null, n: null, e: null });
  // Where each particle is now, inside the turning atom; and how long until it sets off.
  const now = useRef<Record<Particle, { at: THREE.Vector3; wait: number }[]>>({ p: [], n: [], e: [] });
  const ghosts = useRef<Ghost[]>([]);
  const colors = useMemo(() => ({ p: new THREE.Color(COLORS.p), n: new THREE.Color(COLORS.n), e: new THREE.Color(COLORS.e), gold: new THREE.Color(GOLD) }), []);
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);

  // Which particle is under the pointer, for picking one out of the atom.
  useEffect(() => {
    hands.nearest = (x, y, reach) => {
      const g = turning.current;
      if (!g) return null;
      const box = dom.getBoundingClientRect();
      let best: { what: Particle; index: number; score: number } | null = null;
      for (const what of PARTICLES)
        now.current[what].forEach(({ at }, index) => {
          if (what === "e" && cloud) return;
          v.copy(at).applyMatrix4(g.matrixWorld);
          const far = v.distanceTo(camera.position);
          v.project(camera);
          const d = Math.hypot(box.left + ((v.x + 1) / 2) * box.width - x, box.top + ((1 - v.y) / 2) * box.height - y);
          // Of those the pointer touches, the one in front.
          const score = far * 1000 + d;
          if (d <= reach && (!best || score < best.score)) best = { what, index, score };
        });
      if (!best) return null;
      const { what, index } = best as { what: Particle; index: number };
      return { what, index, at: now.current[what][index].at.clone().applyMatrix4(g.matrixWorld) };
    };
    return () => {
      hands.nearest = null;
    };
  }, [camera, dom, cloud]);

  useFrame(({ clock }, dt) => {
    const g = turning.current;
    if (!g) return;
    const d = Math.min(dt, 0.05);
    turn(g, d, still, clock.elapsedTime);
    g.updateMatrixWorld();
    const { held } = hands;
    if (hands.returned) {
      ghosts.current.push({ ...hands.returned, scale: 1 });
      hands.returned = null;
    }
    const k = still ? 1 : 1 - Math.exp(-d * 7.5);
    for (const what of PARTICLES) {
      const mesh = balls.current[what];
      if (!mesh) continue;
      const list = now.current[what];
      const want = counts[what];
      // Taken out: the one pulled by hand, or the last one. It floats back to its pad.
      while (list.length > want) {
        const pulled = hands.pulled?.what === what ? hands.pulled : null;
        const gone = list.splice(pulled ? pulled.index : list.length - 1, 1)[0];
        const from = pulled ? pulled.at.clone() : gone.at.clone().applyMatrix4(g.matrixWorld);
        if (pulled) hands.pulled = null;
        if (!still && ghosts.current.length < SPARE && list.length - want < 2) ghosts.current.push({ what, at: from, scale: 1 });
      }
      // Put in: from the hand, from its pad, or (a whole atom) up out of the projector.
      const many = want - list.length > 1;
      for (let i = 0; list.length < want; i += 1) {
        const by = hands.dropped?.what === what ? hands.dropped.at : null;
        hands.dropped = by ? null : hands.dropped;
        const from = by ? by.clone() : many ? new THREE.Vector3(Math.sin(i * 2.4) * 0.12, 0.01, ATOM_AT.z + Math.cos(i * 2.4) * 0.12) : padTop(what);
        list.push({ at: g.worldToLocal(from), wait: many && !still ? i * 0.035 : 0 });
      }
      list.forEach((b, i) => {
        if (what === "e") {
          const seat = seats[i];
          // Each shell turns slowly, slow enough to count; the first electron starts at the top.
          const a = Math.PI / 2 - seat.turn - (still ? 0 : clock.elapsedTime * 0.1 * (seat.shell % 2 ? -1 : 1));
          v.set(Math.cos(a) * SHELL_R[seat.shell], Math.sin(a) * SHELL_R[seat.shell], 0).applyQuaternion(TIPS[seat.shell]);
        } else v.copy(NUCLEUS_SLOTS[order[what][i]]).sub(order.middle);
        b.wait = Math.max(0, b.wait - d);
        if (b.wait === 0) b.at.lerp(v, k);
        const inHand = held?.moved && held.what === what && held.index === i;
        const hidden = inHand || b.wait > 0 || (what === "e" && cloud);
        if (inHand) b.at.copy(g.worldToLocal(w.copy(held.at)));
        mesh.setMatrixAt(i, m4.compose(b.at, noTurn, scale.setScalar(hidden && !inHand ? 0 : 1)));
        mesh.setColorAt(i, what === "e" && gold && seats[i].shell === inShells.length - 1 ? colors.gold : colors[what]);
      });
      // A new one in the hand, and those floating home.
      let n = list.length;
      const extra = (at: THREE.Vector3, size: number) => {
        mesh.setMatrixAt(n, m4.compose(g.worldToLocal(w.copy(at)), noTurn, scale.setScalar(size)));
        mesh.setColorAt(n, colors[what]);
        n += 1;
      };
      if (held?.moved && held.what === what && held.index === null) extra(held.at, 1.15);
      for (const gh of ghosts.current) {
        if (gh.what !== what || n >= mesh.instanceMatrix.count) continue;
        v.copy(padTop(what));
        gh.at.lerp(v, still ? 1 : 1 - Math.exp(-d * 6));
        gh.scale = Math.min(1, gh.at.distanceTo(v) * 25);
        extra(gh.at, gh.scale);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    ghosts.current = ghosts.current.filter((gh) => gh.scale > 0.05);
  });
  const capacity = (what: Particle) => MOST[what] + SPARE + 1;
  return (
    <group position={[ATOM_AT.x, ATOM_AT.y, 0]}>
      <group ref={turning}>
        {PARTICLES.map((what) => (
          <instancedMesh
            key={what}
            ref={(m) => {
              // The colors are made at once, so the shader is built with them.
              if (m && !m.instanceColor) m.setColorAt(0, color.set(COLORS[what]));
              balls.current[what] = m;
            }}
            args={[shapeOf(kit, what), kit[what], capacity(what)]}
            frustumCulled={false}
            raycast={() => null}
          />
        ))}
        {!cloud && inShells.map((_, i) => <Ring key={i} shell={i} gold={gold && i === inShells.length - 1} />)}
        {cloud && inShells.map((m, i) => <Haze key={i} electrons={m} radius={SHELL_R[i]} gold={gold && i === inShells.length - 1} />)}
      </group>
      <Welcome counts={counts} cloud={cloud} />
    </group>
  );
}

/** Turns with the student's drag and coasts; left alone, it drifts back to face them, and sways a little so its depth shows. */
function turn(g: THREE.Group, d: number, still: boolean, t: number) {
  const { spin } = hands;
  if (!spin.holding) {
    spin.idle += d;
    spin.yaw += spin.vYaw * d;
    spin.vYaw *= Math.exp(-d * 2.2);
    if (spin.idle > 3) {
      const back = still ? 1 : 1 - Math.exp(-d * 1.6);
      // The short way round.
      spin.yaw = Math.atan2(Math.sin(spin.yaw), Math.cos(spin.yaw));
      spin.yaw -= spin.yaw * back;
      spin.pitch -= spin.pitch * back;
    }
  } else spin.idle = 0;
  const sway = still ? 0 : Math.sin(t * 0.45) * 0.16;
  g.quaternion.setFromAxisAngle(v.set(1, 0, 0), spin.pitch).multiply(q.setFromAxisAngle(w.set(0, 1, 0), spin.yaw + sway));
}

function Ring({ shell, gold }: { shell: number; gold: boolean }) {
  const r = SHELL_R[shell];
  const made = useMade(() => ({ band: new THREE.RingGeometry(r - 0.0075, r + 0.0075, 128), blue: haloMaterial("#59c8ff", r - 0.0075, r + 0.0075, 0.75), gold: haloMaterial(GOLD, r - 0.0075, r + 0.0075, 1) }));
  return <mesh geometry={made.band} material={gold ? made.gold : made.blue} quaternion={TIPS[shell]} renderOrder={3} raycast={() => null} />;
}

/** While a particle is held: where it will go lights up. The nucleus, or the shell with room. */
function Welcome({ counts, cloud }: { counts: Counts; cloud: boolean }) {
  const made = useMade(() => ({ ball: new THREE.SphereGeometry(1, 32, 20), nucleus: globeMaterial("#ffb7a8", 1), shell: globeMaterial("#59c8ff", 0.9) }));
  const nucleus = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.Mesh>(null);
  const glow = useRef(0);
  useFrame((_, dt) => {
    const held = hands.held?.moved ? hands.held : null;
    glow.current += ((held ? (hands.over ? 1 : 0.55) : 0) - glow.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 12));
    hands.live.current = held ? (hands.over ? 1 : 0.5) : 0;
    const e = held?.what === "e";
    const size = held?.index !== null ? counts.e : counts.e + 1;
    if (nucleus.current) {
      if (held) nucleus.current.userData.on = !e;
      nucleus.current.visible = glow.current > 0.02 && !!nucleus.current.userData.on;
      nucleus.current.scale.setScalar(Math.max(0.026, NUCLEON_R * 1.25 * Math.cbrt(counts.p + counts.n + 1) + 0.008));
      setLight(made.nucleus, "uStrength", glow.current);
    }
    if (shell.current) {
      if (held) shell.current.userData.on = e;
      shell.current.visible = glow.current > 0.02 && !!shell.current.userData.on;
      shell.current.scale.setScalar(SHELL_R[Math.max(0, shells(Math.min(size, MOST.e)).length - 1)] + (cloud ? 0.012 : 0));
      setLight(made.shell, "uStrength", glow.current);
    }
  });
  return (
    <>
      <mesh ref={nucleus} geometry={made.ball} material={made.nucleus} visible={false} renderOrder={4} raycast={() => null} />
      <mesh ref={shell} geometry={made.ball} material={made.shell} visible={false} renderOrder={4} raycast={() => null} />
    </>
  );
}

/** A shell as a cloud: dots where its electrons might be found, all the way round. */
function Haze({ electrons, radius, gold }: { electrons: number; radius: number; gold: boolean }) {
  const geometry = useMemo(() => {
    const n = 260 * electrons;
    const p = new Float32Array(n * 3);
    // Seeded by the dot's own number, so the cloud doesn't jump when the page redraws.
    const r = (i: number) => {
      const s = Math.sin(i * 127.1 + radius * 9871) * 43758.5453;
      return s - Math.floor(s);
    };
    for (let i = 0; i < n; i += 1) {
      const z = r(i * 4) * 2 - 1;
      const a = r(i * 4 + 1) * Math.PI * 2;
      const d = radius + (r(i * 4 + 2) + r(i * 4 + 3) - 1) * 0.022;
      const flat = Math.sqrt(1 - z * z);
      p.set([Math.cos(a) * flat * d, z * d, Math.sin(a) * flat * d], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, [electrons, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <points geometry={geometry} renderOrder={3} raycast={() => null}>
      <pointsMaterial color={gold ? GOLD : "#6fc4ff"} size={0.0024} transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </points>
  );
}
