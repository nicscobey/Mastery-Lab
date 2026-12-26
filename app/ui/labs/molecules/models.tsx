"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ELEMENTS, bondDirections, bondType, canHydrogenBond, directions, facingOf, isPolar, moleculeOf, netDipole, partialCharges, puller, type Arrow, type Domains, type El, type Molecule, type MoleculeId, type Vec } from "@/lib/labs/molecules/chem";
import { usePick } from "../shell/pick";
import { hands } from "../shell/hologram/hands";
import { HOLO, globeMaterial, useMade } from "../shell/hologram/light";
import { turnWithTable, turntable } from "../shell/hologram/turntable";
import { BOND_L, CENTER_R, PAIR_SCALE, PAIR_X, centerR, outerR } from "./places";
import { Ball, Delta, DipoleArrow, LonePair, Sticks, reducedMotion } from "./parts";

// What floats over the hologram table, and turns with it: a center atom being built on, two atoms sharing
// electrons, one molecule in the electric field, or a pair of molecules.

const UP = new THREE.Vector3(0, 1, 0);
const v = (d: Vec) => new THREE.Vector3(...d);
/** Seen a little from the side and above, so four domains look solid and nothing hides behind the center. */
const TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, -0.2, 0));
const restOf = (domains: number) => (domains >= 4 ? TILT.clone() : new THREE.Quaternion());

const LEFT = new THREE.Vector3(-1, 0, 0);
const pull = new THREE.Vector3();
const goal = new THREE.Quaternion();

const base = new THREE.Quaternion();
const shown = new THREE.Quaternion();

/**
 * Holds a model as it's first seen, turned with the table. `field`: the
 * electric field is on, and `lean` is which way its δ− end is: once the
 * student lets go, that end swings to the positive plate. With no such end,
 * the model stays exactly as it was left.
 */
function Turning({ rest, field = false, lean = null, sway = !field, group, children }: { rest: number; field?: boolean; lean?: THREE.Vector3 | null; /** A slow rock, so its depth shows. */ sway?: boolean; group?: React.RefObject<THREE.Group | null>; children: React.ReactNode }) {
  const own = useRef<THREE.Group>(null);
  const ref = group ?? own;
  const still = useMemo(() => reducedMotion(), []);
  const first = useMemo(() => restOf(rest), [rest]);
  /** How far the field has turned it from where the table has it. */
  const swung = useRef(new THREE.Quaternion());
  useFrame(({ clock }, dt) => {
    const g = ref.current;
    if (!g) return;
    shown.copy(g.quaternion);
    turnWithTable(g, sway && !still ? Math.sin(clock.elapsedTime * 0.4) * 0.12 : 0);
    base.copy(g.quaternion).multiply(first);
    // The table settles back upright a while after it's let go. In the field, that isn't the field's doing, so it doesn't show.
    if (field && !turntable.holding && !turntable.home && turntable.idle > 3) swung.current.copy(shown).multiply(base.clone().invert());
    shown.copy(swung.current).multiply(base);
    if (lean && !turntable.holding) {
      pull.copy(lean).normalize().applyQuaternion(shown);
      const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 3.6);
      shown.slerp(goal.setFromUnitVectors(pull, LEFT).multiply(shown), k);
      swung.current.copy(shown).multiply(base.invert());
    }
    g.quaternion.copy(shown);
  });
  return <group ref={ref}>{children}</group>;
}

// ---------------------------------------------------------------- building a shape

type Kind = keyof Domains;
/** Where a domain is on its way to its place: its direction, and how much too far out. */
type Place = { dir: THREE.Vector3; out: number };
const KINDS: readonly Kind[] = ["atoms", "pairs"];
/** How far out the middle of each is: what the student takes hold of. */
const HOLD: Record<Kind, number> = { atoms: BOND_L, pairs: CENTER_R + 0.024 };
const aim = new THREE.Vector3();
const spot = new THREE.Vector3();

/** `pads`: where each kind of domain comes from, in the room. */
export function ShapeModel({ domains, pads }: { domains: Domains; pads: Record<Kind, THREE.Vector3> }) {
  const at = useMemo(() => directions(domains), [domains]);
  const still = useMemo(() => reducedMotion(), []);
  const turning = useRef<THREE.Group>(null);
  const groups = useRef<Record<Kind, (THREE.Group | null)[]>>({ atoms: [], pairs: [] });
  const now = useRef<Record<Kind, Place[]>>({ atoms: [], pairs: [] });
  const first = useRef(true);
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);

  // Which domain is under the pointer, for taking one off.
  useEffect(() => {
    hands.nearest = (x, y, reach) => {
      const g = turning.current;
      if (!g) return null;
      const box = dom.getBoundingClientRect();
      let best: { what: Kind; index: number; at: THREE.Vector3; d: number } | null = null;
      for (const what of KINDS)
        at[what].forEach((dir, index) => {
          const where = spot.set(...dir).multiplyScalar(HOLD[what]).applyMatrix4(g.matrixWorld).clone();
          spot.copy(where).project(camera);
          const d = Math.hypot(box.left + ((spot.x + 1) / 2) * box.width - x, box.top + ((1 - spot.y) / 2) * box.height - y);
          if (d <= reach + 12 && (!best || d < best.d)) best = { what, index, at: where, d };
        });
      return best;
    };
    return () => {
      hands.nearest = null;
    };
  }, [at, camera, dom]);

  useFrame((_, dt) => {
    const g = turning.current;
    if (!g) return;
    g.updateMatrixWorld();
    const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 5.5);
    // One was pulled off: the others close up from where they are.
    const { pulled, dropped, held } = hands;
    if (pulled) now.current[pulled.what as Kind]?.splice(pulled.index, 1);
    for (const what of KINDS) {
      const places = now.current[what];
      places.length = Math.min(places.length, at[what].length);
      at[what].forEach((dir, i) => {
        aim.set(...dir);
        if (!places[i]) {
          // A new one comes from the student's hand, or from its pad.
          const from = g.worldToLocal((dropped?.what === what ? dropped.at : pads[what]).clone());
          places[i] = first.current || still ? { dir: aim.clone(), out: 0 } : { dir: from.clone().normalize(), out: from.length() - HOLD[what] };
        }
        const n = places[i];
        n.out += (0 - n.out) * k;
        // Exactly opposite: nudged off the line, so it goes round rather than through.
        if (n.dir.dot(aim) < -0.98) n.dir.x += 0.12;
        n.dir.lerp(aim, k).normalize();
        const m = groups.current[what][i];
        if (!m) return;
        m.visible = true;
        if (held?.moved && held.index === i && held.what === what) {
          // In the student's hand, still pointing away from the center.
          g.worldToLocal(spot.copy(held.at));
          m.quaternion.setFromUnitVectors(UP, aim.copy(spot).normalize());
          m.position.copy(spot).addScaledVector(aim, -HOLD[what]);
        } else {
          m.quaternion.setFromUnitVectors(UP, n.dir);
          m.position.copy(n.dir).multiplyScalar(n.out);
        }
      });
    }
    first.current = false;
    hands.dropped = hands.pulled = null;
  });
  return (
    <Turning rest={4} group={turning}>
      <Ball el={null} r={CENTER_R} plain="#4c5f70" />
      {KINDS.flatMap((what) =>
        at[what].map((_, i) => (
          <group key={`${what} ${i}`} visible={false} ref={(m) => void (groups.current[what][i] = m)}>
            {what === "atoms" ? <JoinedAtom /> : <LonePair from={CENTER_R * 0.92} />}
          </group>
        )),
      )}
    </Turning>
  );
}
const JoinedAtom = () => (
  <>
    <Sticks order={1} from={CENTER_R * 0.9} to={BOND_L - 0.018} />
    <group position={[0, BOND_L, 0]}>
      <Ball el={null} r={outerR(null)} />
    </group>
  </>
);

// ---------------------------------------------------------------- one molecule

/** A molecule's balls, sticks and lone pairs. `signs`: its δ+ and δ−. */
function MoleculeParts({ m, signs, arrows, clickable }: { m: Molecule; signs: boolean; arrows?: readonly Arrow[]; clickable?: boolean }) {
  const at = useMemo(() => bondDirections(m), [m]);
  const charge = useMemo(() => partialCharges(m), [m]);
  const rc = centerR(m.center);
  return (
    <>
      <Ball el={m.center} r={rc} />
      {signs && charge.center !== 0 && <Delta charge={charge.center} r={rc} />}
      {at.atoms.map((d, i) => {
        const el = m.bonds[i].to;
        const r = outerR(el);
        const own = charge.outer[i];
        const body = (
          <>
            <Sticks order={m.bonds[i].order} from={rc * 0.85} to={BOND_L - r * 0.8} />
            {arrows && arrows[i] !== 0 && <DipoleArrow from={rc * 0.75} to={BOND_L - r * 0.5} flip={arrows[i] === -1} />}
          </>
        );
        return (
          <group key={i} quaternion={new THREE.Quaternion().setFromUnitVectors(UP, v(d))}>
            {clickable ? <BondPick at={i}>{body}</BondPick> : body}
            <group position={[0, BOND_L, 0]}>
              <Ball el={el} r={r} />
              {signs && own !== 0 && <Delta charge={own} r={r} />}
            </group>
          </group>
        );
      })}
      {at.pairs.map((d, i) => (
        <group key={`p${i}`} quaternion={new THREE.Quaternion().setFromUnitVectors(UP, v(d))}>
          <LonePair from={rc * 0.92} />
        </group>
      ))}
    </>
  );
}

function BondPick({ at, children }: { at: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick(`bond-${at}`, ref);
  return (
    <group {...pick}>
      <group ref={ref}>{children}</group>
      <mesh position={[0.006, BOND_L / 2, 0]}>
        <cylinderGeometry args={[0.022, 0.022, BOND_L * 0.8, 8]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

export function OneMolecule({ id, arrows, field, signs, clickable }: { id: MoleculeId; arrows: readonly Arrow[]; field: boolean; signs: boolean; clickable: boolean }) {
  const m = moleculeOf(id);
  const lean = useMemo(() => (field && isPolar(m) ? v(netDipole(m)) : null), [field, m]);
  return (
    <Turning rest={m.bonds.length + m.pairs} field={field} lean={lean}>
      <MoleculeParts m={m} signs={signs} arrows={arrows} clickable={clickable} />
    </Turning>
  );
}

// ---------------------------------------------------------------- one bond

const HALF = 0.066;
const DOTS = 1500;

/** Where the shared electrons spend their time: between the atoms, drawn toward whichever pulls harder, or wholly round it. */
function cloudOf(left: El, right: El): Float32Array {
  const ionic = bondType(left, right) === "ionic";
  const d = ELEMENTS[right].en - ELEMENTS[left].en;
  const lean = ionic ? Math.sign(d) : Math.max(-0.72, Math.min(0.72, d * 0.5));
  const out = new Float32Array(DOTS * 3);
  // Seeded by the dot's own number, so the same dot moves when the cloud does.
  const r = (i: number) => {
    const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
    return s - Math.floor(s);
  };
  for (let i = 0; i < DOTS; i += 1) {
    const z = r(i * 4) * 2 - 1;
    const a = r(i * 4 + 1) * Math.PI * 2;
    const far = Math.cbrt(r(i * 4 + 2));
    const flat = Math.sqrt(1 - z * z);
    const long = ionic ? 0.056 : 0.078 - Math.abs(lean) * 0.02;
    const wide = ionic ? 0.056 : 0.043;
    out.set([lean * HALF + z * far * long, Math.cos(a) * flat * far * wide, Math.sin(a) * flat * far * wide], i * 3);
  }
  return out;
}

/** The atom on the right, coming in from the student's hand or its pad when it's swapped. */
function SwappedIn({ el, pad, children }: { el: El; pad: THREE.Vector3 | undefined; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const was = useRef(el);
  const still = useMemo(() => reducedMotion(), []);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g?.parent) return;
    if (was.current !== el) {
      was.current = el;
      const from = hands.dropped?.what === el ? hands.dropped.at : pad;
      if (from && !still) g.position.copy(g.parent.worldToLocal(from.clone()));
      hands.dropped = null;
    }
    g.position.lerp(aim.set(HALF, 0, 0), still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 5.5));
  });
  return (
    <group ref={ref} position={[HALF, 0, 0]}>
      {children}
    </group>
  );
}

/** `pad`: where the right atom came from. */
export function BondModel({ left, right, signs, pad }: { left: El; right: El; signs: boolean; pad: THREE.Vector3 | undefined }) {
  const target = useMemo(() => cloudOf(left, right), [left, right]);
  const still = useMemo(() => reducedMotion(), []);
  const points = useRef<THREE.Points>(null);
  const [geometry] = useState(() => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(target.slice(), 3)));
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame((_, dt) => {
    if (!points.current) return;
    const p = points.current.geometry.attributes.position as THREE.BufferAttribute;
    const now = p.array as Float32Array;
    if (Math.abs(now[0] - target[0]) + Math.abs(now[1] - target[1]) < 1e-6) return;
    const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 3);
    for (let i = 0; i < now.length; i += 1) now[i] += (target[i] - now[i]) * k;
    p.needsUpdate = true;
  });
  const strong = puller(left, right);
  const ionic = bondType(left, right) === "ionic";
  const atom = (el: El) => {
    const r = outerR(el) * 1.25;
    const charge = strong === null ? 0 : strong === el ? -1 : 1;
    return (
      <>
        <Ball el={el} r={r} mark={ionic && signs ? `${el}${charge === 1 ? "⁺" : "⁻"}` : undefined} />
        {signs && !ionic && charge !== 0 && <Delta charge={charge as 1 | -1} r={r} />}
      </>
    );
  };
  return (
    <Turning rest={2}>
      <group scale={1.25}>
        <group position={[-HALF, 0, 0]}>{atom(left)}</group>
        <SwappedIn el={right} pad={pad}>
          {atom(right)}
        </SwappedIn>
        <points ref={points} geometry={geometry} frustumCulled={false} raycast={() => null}>
          <pointsMaterial color={HOLO.light} size={0.0042} transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </points>
      </group>
    </Turning>
  );
}

// ---------------------------------------------------------------- two molecules

const RIGHT = new THREE.Vector3(1, 0, 0);
/** Which way the end that starts out in front points: an H that can hydrogen bond, or the δ− end. A nonpolar one is shown flat on, side by side. */
function frontOf(m: Molecule): THREE.Vector3 {
  if (canHydrogenBond(m)) return v(bondDirections(m).atoms.at(-1)!);
  return isPolar(m) ? v(netDipole(m)).normalize() : v([0, -1, 0]);
}

const spin = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);

export function PairModel({ id, turn, heated, temp }: { id: MoleculeId; turn: number; heated: boolean; /** °C, while they're being warmed. */ temp: number | null }) {
  const m = moleculeOf(id);
  const facing = facingOf(m, turn);
  const still = useMemo(() => reducedMotion(), []);
  const front = useMemo(() => frontOf(m), [m]);
  const leftQ = useMemo(() => new THREE.Quaternion().setFromUnitVectors(front, RIGHT), [front]);
  const rightQ = useMemo(() => new THREE.Quaternion().setFromUnitVectors(front, LEFT), [front]);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const apart = useRef(facing === "none" ? PAIR_X.none : PAIR_X[facing]);
  const turned = useRef(turn);
  const flicker = useRef(1);
  const clouds = useRef<THREE.Group>(null);
  const lines = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const pick = usePick("second", body);
  const london = !isPolar(m);
  const made = useMade(() => ({ cloud: new THREE.SphereGeometry(0.085, 40, 24), light: globeMaterial(HOLO.light, 1.1) }));
  // Where the force's dashes start and end: the skins of the two atoms facing each other.
  const single = m.bonds.find((_, i) => v(bondDirections(m).atoms[i]).dot(front) > 0.98);
  const reachLeft = (single ? BOND_L + outerR(single.to) : london ? 0.045 : 0.075) * PAIR_SCALE + 0.004;
  // Turned round, the other end faces: an atom there (HBr's H), or the center.
  const behind = m.bonds.find((_, i) => v(bondDirections(m).atoms[i]).dot(front) < -0.98);
  const reachRight = (behind ? BOND_L + outerR(behind.to) : london ? 0.045 : centerR(m.center) + 0.004) * PAIR_SCALE + 0.004;
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const k = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 4.5);
    const wantX = heated ? PAIR_X.apart : facing === "none" ? PAIR_X.none : PAIR_X[facing];
    apart.current += (wantX - apart.current) * k;
    // The short way round: 3 to 0 goes on a quarter turn, not back three.
    let by = (turn - turned.current) % 4;
    if (by < 0) by += 4;
    if (by > 2) by -= 4;
    turned.current += by * k;
    const shake = still ? 0 : temp !== null ? 0.0008 + 0.0045 * Math.min(1, (temp + 200) / 300) : heated ? 0.003 : 0.0006;
    if (left.current && right.current) {
      left.current.position.set(-apart.current + Math.sin(t * 31) * shake, Math.cos(t * 27) * shake, 0);
      right.current.position.set(apart.current + Math.sin(t * 29 + 2) * shake, Math.cos(t * 33 + 1) * shake, 0);
      right.current.quaternion.copy(spin.setFromAxisAngle(Z, turned.current * (Math.PI / 2))).multiply(rightQ);
    }
    // London dispersion: both clouds slosh the same way, so facing sides are always unlike.
    const slosh = still ? 1 : Math.sin(t * 1.7);
    flicker.current = london ? Math.min(1, Math.abs(slosh) * 1.3) : 1;
    clouds.current?.children.forEach((c) => (c.position.x = Math.sign(c.position.x) * apart.current + slosh * 0.011));
    if (lines.current) {
      lines.current.visible = !heated && (facing === "opposite" || facing === "none");
      const from = -apart.current + reachLeft;
      const to = apart.current - reachRight;
      lines.current.children.forEach((c, i, all) => {
        c.position.set(from + ((i + 0.5) / all.length) * (to - from), 0, 0);
        ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = flicker.current;
      });
    }
  });
  return (
    <Turning rest={2}>
      <group ref={left} quaternion={leftQ} scale={PAIR_SCALE}>
        <MoleculeParts m={m} signs={!london} />
      </group>
      <group ref={right} scale={PAIR_SCALE} {...pick}>
        <group ref={body}>
          <MoleculeParts m={m} signs={!london} />
        </group>
        <mesh>
          <sphereGeometry args={[0.13, 12, 8]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
      {london && (
        <group ref={clouds}>
          {[-1, 1].map((k) => (
            <mesh key={k} position={[k * PAIR_X.none, 0, 0]} geometry={made.cloud} material={made.light} renderOrder={3} raycast={() => null} />
          ))}
        </group>
      )}
      <group ref={lines}>
        {Array.from({ length: 6 }, (_, i) => (
          <mesh key={i} rotation={[0, 0, Math.PI / 2]} renderOrder={5}>
            <capsuleGeometry args={[0.0022, 0.0035, 4, 10]} />
            <meshBasicMaterial color={HOLO.gold} transparent depthTest={false} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </Turning>
  );
}
