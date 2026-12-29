import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Model } from "./body-model";
import type { PLACED } from "@/lib/labs/dissection/placed";
import type { Region } from "@/lib/labs/dissection/region";
import { useFrame } from "@react-three/fiber";
import { attend, glow, outline, setArms, show, showInside, tissue } from "./tissue";

// The whole body, lying on a steel table. It's what a student sees first, and
// what stays round every region: only that region's own piece of skin is taken
// off it, in regions.mjs, to be peeled. Its own numbers are packed small.

/** One of the packed model's meters, in the body's millimeters; and its middle. */
const PACKED = 1 / 0.00045, MIDDLE: [number, number, number] = [0, 780, 100];
/** The body's back and front, mm: what lies on the table. */
export const BACK = -62, FRONT = 256;

/** The body's arms once it has been turned over: from where they lie on their backs, turned at the shoulder (mm). */
export function reachOf(body: Placed, by: number) {
  const s = new THREE.Vector3(...(body.shoulder as [number, number, number]));
  return new THREE.Matrix4().makeTranslation(s).multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...(body.axis as [number, number, number])), body.prone * by)).multiply(new THREE.Matrix4().makeTranslation(s.negate()));
}
const turnedArm = new THREE.Matrix4(), kept = new THREE.Matrix4();
/** A click tests an arm's skin where it's drawn. */
function hitArm(this: THREE.Mesh, r: THREE.Raycaster, hits: THREE.Intersection[]) { kept.copy(this.matrixWorld); this.matrixWorld.multiply(turnedArm); THREE.Mesh.prototype.raycast.call(this, r, hits); this.matrixWorld.copy(kept); }
/** The same, for the skin's own packed numbers. */
export function layArms(body: Placed, by: number) {
  turnedArm.makeScale(1 / PACKED, 1 / PACKED, 1 / PACKED).multiply(new THREE.Matrix4().makeTranslation(-MIDDLE[0], -MIDDLE[1], -MIDDLE[2])).multiply(reachOf(body, by)).multiply(new THREE.Matrix4().makeTranslation(...MIDDLE)).multiply(new THREE.Matrix4().makeScale(PACKED, PACKED, PACKED));
  const [x, y, z] = body.shoulder; setArms(body.prone * by, new THREE.Vector3(x - MIDDLE[0], y - MIDDLE[1], z - MIDDLE[2]).divideScalar(PACKED), new THREE.Vector3(...(body.axis as [number, number, number])));
}

/** From the skin's packed numbers to the body's millimeters. */
export const UNPACK = new THREE.Matrix4().makeTranslation(...MIDDLE).multiply(new THREE.Matrix4().makeScale(PACKED, PACKED, PACKED));
/** Tells each point of a region's own skin how much it goes with an arm, as the body's skin there does, so that the two still meet when the arms turn at the shoulder. From the nearest few points of the body's piece. */
export function joinSkin(body: Model, region: Region, skins: THREE.BufferGeometry[]) {
  const at: number[] = [], arm: number[] = [];
  for (const p of body.parts) {
    if (!p.key?.split(" ").includes(region.id)) continue;
    const g = body.geo.get(p.id)!, v = g.getAttribute("position").array, a = g.getAttribute("arm").array;
    for (let i = 0; i < a.length; i += 1) { at.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); arm.push(a[i]); }
  }
  const same = arm.every((a) => a === arm[0]), to = toBody(region), q = new THREE.Vector3();
  for (const g of skins) {
    const v = g.getAttribute("position"), out = new Float32Array(v.count);
    for (let i = 0; i < v.count; i += 1) {
      if (same) { out[i] = arm[0] ?? 0; continue; }
      q.fromBufferAttribute(v, i).applyMatrix4(to);
      const d = [1e9, 1e9, 1e9], w = [0, 0, 0];
      for (let k = 0; k < arm.length; k += 1) {
        const e = (at[k * 3] - q.x) ** 2 + (at[k * 3 + 1] - q.y) ** 2 + (at[k * 3 + 2] - q.z) ** 2;
        if (e >= d[2]) continue;
        let j = 2; while (j > 0 && e < d[j - 1]) { d[j] = d[j - 1]; w[j] = w[j - 1]; j -= 1; }
        d[j] = e; w[j] = arm[k];
      }
      let sum = 0, all = 0; for (let j = 0; j < 3; j += 1) { const s = 1 / (d[j] + 1e-10); sum += w[j] * s; all += s; }
      out[i] = sum / all;
    }
    g.setAttribute("arm", new THREE.BufferAttribute(out, 1));
  }
}
/** From a region's own meters to the skin's packed numbers, on the body as it lies on its back. */
export const toBody = (region: Region) => placeOf(region).multiply(UNPACK).invert();

/** From the body's millimeters to a region's own meters. */
export type Placed = (typeof PLACED)["male"];

export function placeOf(region: Region) {
  const { at, tilt, pitch = 0 } = region.on;
  return new THREE.Matrix4().makeScale(region.scale, region.scale, region.scale).multiply(new THREE.Matrix4().makeRotationX(pitch)).multiply(new THREE.Matrix4().makeRotationZ(-tilt)).multiply(new THREE.Matrix4().makeTranslation(-at[0], -at[1], -at[2]));
}

export function Cadaver({ model, region, open, shut, cut, only, pick }: {
  model: Model;
  region: Region;
  /** The region's own model has taken over from its piece of skin. */
  open: boolean;
  /** Its skin is still closed: then the body's own piece stays, just under it. */
  shut: React.RefObject<boolean>;
  /** Its skin has been opened, so the fat inside shows. */
  cut: boolean;
  /** Just the outline, when one muscle is looked at by itself. */
  only: "body" | "outline";
  /** Choosing a region on the whole body, if that's what a click does now. */
  pick: ((id: string) => void) | null;
}) {
  const [over, setOver] = useState<string | null>(null);
  const made = useMemo(() => ({ body: tissue("body"), /** The body's own piece, just under the region's skin until that's opened: no slit shows where the two were cut. */ own: Object.assign(tissue("body"), { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 }), lit: tissue("body"), cloth: tissue("cloth"), line: outline(true), over: outline(false) }), []);
  useEffect(() => { glow(made.lit, 0.3); return () => { for (const m of Object.values(made)) m.dispose(); document.body.style.cursor = ""; }; }, [made]);
  useEffect(() => showInside(made.body, cut ? 1 : 0), [made, cut]);
  // The cloth and the skin stay put while a muscle moves the bones.
  useEffect(() => { for (const m of [made.body, made.own, made.lit, made.cloth]) (m.uniforms.uMoves.value as THREE.Vector2).set(0, 0); }, [made]);
  const line = only === "outline";
  // Close up, the rest of the body goes quiet.
  useFrame((_, dt) => { show(made.own, shut.current); for (const m of [made.body, made.cloth]) attend(m, pick ? 0 : 0.5, 0, 1 - Math.exp(-Math.min(dt, 0.05) * 3)); });
  return (
    <group renderOrder={50} position={MIDDLE} scale={PACKED}>
      {model.parts.map((p) => {
        if (p.id.startsWith("cloth")) return <mesh key={p.id} geometry={model.geo.get(p.id)} material={line ? made.over : made.cloth} renderOrder={line ? 3 : 0} raycast={() => null} />;
        const of = p.key?.split(" ") ?? [], mine = of.includes(region.id);
        if (open && mine && !line) return <mesh key={p.id} geometry={model.geo.get(p.id)} material={made.own} raycast={() => null} />;
        const chosen = pick && p.key;
        return (
          <mesh
            key={p.id} geometry={model.geo.get(p.id)} material={line ? made.line : pick && over && of.includes(over) ? made.lit : made.body} renderOrder={line ? 3 : 0}
            raycast={line || !pick ? () => null : of.some((x) => x.includes("arm")) ? hitArm : THREE.Mesh.prototype.raycast}
            {...(chosen ? {
              onClick: (e: ThreeEvent<MouseEvent>) => { if (e.delta > 5) return; e.stopPropagation(); document.body.style.cursor = ""; setOver(null); pick(of[0]); },
              onPointerOver: () => { setOver(of[0]); document.body.style.cursor = "pointer"; },
              onPointerOut: () => { setOver(null); document.body.style.cursor = ""; },
            } : {})}
          />
        );
      })}
    </group>
  );
}

/** The steel table, in the body's millimeters, its top at z = 0. From below it isn't drawn, so it never hides the back. */
export function Steel({ seen }: { /** How much of it is drawn, 0 to 1: it goes when it would be in the way. */ seen: React.RefObject<number> }) {
  const top = useRef<THREE.Group>(null);
  useFrame(() => { const g = top.current; if (!g) return; const a = seen.current; g.visible = a > 0.02; g.traverse((o) => { if (o instanceof THREE.Mesh) { o.material.opacity = a; o.material.depthWrite = a > 0.6; } }); });
  const made = useMemo(() => {
    const box = (w: number, lo: number, hi: number, r: number) => { const s = new THREE.Shape(); s.moveTo(-w + r, lo); s.lineTo(w - r, lo); s.absarc(w - r, lo + r, r, -Math.PI / 2, 0, false); s.lineTo(w, hi - r); s.absarc(w - r, hi - r, r, 0, Math.PI / 2, false); s.lineTo(-w + r, hi); s.absarc(-w + r, hi - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-w, lo + r); s.absarc(-w + r, lo + r, r, Math.PI, Math.PI * 1.5, false); return s; };
    const rim = box(412, -172, 1732, 60); rim.holes.push(box(392, -152, 1712, 44));
    return { plate: new THREE.ShapeGeometry(box(402, -162, 1722, 52)), rim: new THREE.ExtrudeGeometry(rim, { depth: 26, bevelEnabled: true, bevelSize: 4, bevelThickness: 4, bevelSegments: 2 }) };
  }, []);
  useEffect(() => () => { made.plate.dispose(); made.rim.dispose(); }, [made]);
  return (
    <group ref={top} renderOrder={50}>
      {/* What it stands on. From the front only the edge shows. */}
      <mesh position={[0, 780, -150]} raycast={() => null}><boxGeometry args={[420, 760, 290]} /><meshStandardMaterial color="#16242d" metalness={0.5} roughness={0.6} transparent forceSinglePass /></mesh>
      <mesh geometry={made.plate} raycast={() => null}><meshStandardMaterial color="#74868f" metalness={0.4} roughness={0.8} transparent forceSinglePass /></mesh>
      <mesh geometry={made.rim} raycast={() => null}><meshStandardMaterial color="#b9cad2" metalness={0.85} roughness={0.3} transparent forceSinglePass /></mesh>
    </group>
  );
}
