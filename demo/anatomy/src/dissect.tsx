import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { follow } from "@/app/ui/labs/shell/hologram/follow";
import { turnByHand, turnWithTable } from "@/app/ui/labs/shell/hologram/turntable";
import type { Model } from "./model";
import type { Region } from "./regions";
import { backdrop, fade, flat, folded, glow, setFold, setMotion, setPart, tissue, type Kind } from "./tissue";

// A region on the dissection board: its layers fold back one at a time by
// their handle, one muscle can be looked at by itself with its attachments on
// the bones, and it can be seen working.

export type Look = { view: "layers"; } | { view: "alone"; muscle: string; ends: boolean } | { view: "places"; chosen: string[]; origin: boolean };
export type DissectProps = {
  region: Region;
  look: Look;
  /** Zoomed in: the room is gone and the body fills the screen. */
  zoomed: boolean;
  /** How many layers are open. */
  open: number;
  onOpen: (n: number) => void;
  /** The muscle that's working, if one is: counts up to play it again. */
  work: { muscle: string; seq: number } | null;
  onPick: (layer: string) => void;
  onPlace: (id: string) => void;
};
/** How far each layer is open now, for the picture and for tests. */
export const opened = { now: [] as number[] };
const resetOpened = (n: number) => { opened.now = new Array(n).fill(0); };
const aim = new THREE.Vector3();
const LEAN = -0.62, still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Dissect({ model, at, region, look, zoomed, open, onOpen, work, onPick, onPlace }: { model: Model; at: [number, number, number] } & DissectProps) {
  const spin = useRef<THREE.Group>(null), handle = useRef<THREE.Group>(null), closer = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null);
  const held = useRef<{ layer: number; p: number } | null>(null);
  const zoom = useRef(0), behind = useRef<THREE.Mesh>(null), lean = useRef<THREE.Group>(null);
  const played = useRef({ seq: 0, t: 99 });
  const made = useMemo(() => {
    const folds = region.layers.map(() => flat());
    const mats = Object.fromEntries((["skin", "muscle", "bone", "gut", "liver", "origin", "insertion", "place", "chosen", "faint", "tendon", "artery", "vein"] as Kind[]).map((k) => [k, tissue(k)])) as Record<Kind, THREE.ShaderMaterial>;
    // Bones and the places on them move as whole pieces, so each has its own.
    const own = new Map<string, THREE.ShaderMaterial>();
    for (const id of region.bones) own.set(`bone ${id}`, tissue("bone"));
    for (const { id } of region.places) for (const k of ["origin", "insertion", "place"] as const) own.set(`${k} ${id}`, tissue(k));
    // Places that touch each other are told apart by a lighter and a darker gold.
    region.places.forEach(({ id }, i) => { if (region.back && i % 2) glow(own.get(`place ${id}`)!, -0.02); });
    return { folds, mats, own, back: backdrop(), layer: region.layers.map((l, i) => tissue(l.muscle ? "muscle" : "skin", folds[i])) };
  }, [region]);
  useEffect(() => { resetOpened(region.layers.length); return () => { setMotion(null, 0, region); for (const m of [made.back, ...made.layer, ...Object.values(made.mats), ...made.own.values()]) m.dispose(); }; }, [made, region]);

  const layers = look.view === "layers";
  const top = Math.min(open, region.layers.length - 1), done = open >= region.layers.length;
  const near = look.view === "alone" ? region.layers.find((l) => l.muscle === look.muscle)!.part : null;
  const turned = (look.view === "alone" ? region.layers.find((l) => l.muscle === look.muscle)!.turn : layers ? region.layers[top].turn : 0) ?? 0;
  useFrame((state, dt) => {
    if (spin.current) {
      const g = spin.current, w = window.innerWidth, to = zoomed ? 1 : 0;
      turnWithTable(g);
      zoom.current = still() || Math.abs(to - zoom.current) < 0.001 ? to : zoom.current + (to - zoom.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 2.6));
      const z = zoom.current, near = w < 640 ? [1.12, 0, 0] : [1.24, -0.045, -0.055];
      g.scale.setScalar(1 + (near[0] - 1) * z);
      g.position.set(at[0] * (w < 640 ? 0 : 1) + near[1] * z, at[1] + near[2] * z, at[2]);
      fade(made.back, Math.min(1, z * 1.15));
      if (behind.current) behind.current.visible = z > 0.004;
    }
    region.layers.forEach((l, i) => {
      const goal = held.current?.layer === i ? held.current.p : i < open ? 1 : 0, was = opened.now[i] ?? 0;
      const p = still() ? goal : was + (goal - was) * (1 - Math.exp(-Math.min(dt, 0.05) * (held.current?.layer === i ? 22 : 3.4)));
      opened.now[i] = Math.abs(p - goal) < 0.002 ? goal : p;
      setFold(made.folds[i], l.fold, opened.now[i], region, l.fold.kind === "round" ? (region.layers.length - 1 - i) * 0.014 : 0);
    });
    // One muscle by itself: closer, with its middle in the middle.
    if (closer.current) {
      const g = closer.current, b = near ? model.geo.get(near)!.boundingBox! : null, k = b ? THREE.MathUtils.clamp(0.4 / Math.max(b.max.y - b.min.y, b.max.x - b.min.x), 1, 1.25) : 1;
      const f = still() ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 4);
      g.scale.setScalar(g.scale.x + (k - g.scale.x) * f);
      g.rotation.y += (THREE.MathUtils.degToRad(turned) - g.rotation.y) * f;
      g.position.lerp(aim.set(b ? -((b.min.x + b.max.x) / 2) * k * 0.6 : 0, b ? -((b.min.y + b.max.y) / 2) * k - 0.02 : -0.028, 0), f);
    }
    // A muscle working: it shortens, holds, and lets go.
    const w = played.current;
    if (work && work.seq !== w.seq) { w.seq = work.seq; w.t = 0; }
    w.t += Math.min(dt, 0.05);
    const s = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
    const motion = work ? region.muscles.find((m) => m.id === work.muscle)!.motion : null;
    const pull = !motion ? 0 : motion.undo ? s((w.t - 1.5) / 0.9) * (1 - s((w.t - 2.9) / 0.6)) : s((w.t - 0.35) / 1.1) * (1 - s((w.t - 2.5) / 1.1));
    const bent = motion?.undo ? s((w.t - 0.2) / 0.9) * (1 - s((w.t - 1.5) / 0.9)) : pull;
    setMotion(motion, bent, region);
    for (const [id, m] of made.own) setPart(m, id.slice(id.indexOf(" ") + 1), motion);
    if (lean.current) {
      const side = motion?.from && w.t < 2.9 ? THREE.MathUtils.degToRad(motion.from) : 0;
      lean.current.rotation.y += (side - lean.current.rotation.y) * (still() ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 3.4));
    }
    glow(made.mats.muscle, pull * 0.4);
    glow(made.mats.faint, pull * 0.5);
    if (handle.current && !done) {
      const l = region.layers[top], c = region.center;
      handle.current.position.copy(folded(new THREE.Vector3(...l.grip).sub(new THREE.Vector3(...c)).multiplyScalar(region.scale), made.folds[top]));
      handle.current.position.addScaledVector(made.folds[top].uN.value, 0.006);
      ring.current?.scale.setScalar(held.current ? 1 : 1 + 0.12 * Math.sin(state.clock.elapsedTime * 3.4));
    }
  });
  const take = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const x = e.nativeEvent.clientX, y = e.nativeEvent.clientY, far = Math.min(230, window.innerWidth * 0.42), layer = top;
    // Toward where it's joined, as it looks on the screen.
    const fold = region.layers[layer].fold, facing = Math.cos(THREE.MathUtils.degToRad(turned)), wx = fold.kind === "round" ? facing : -fold.along[0] * facing, wy = fold.kind === "round" ? 0 : fold.along[1];
    held.current = { layer, p: 0 };
    follow(e.nativeEvent, (m) => { held.current = { layer, p: Math.min(1, Math.max(0, ((m.clientX - x) * wx + (m.clientY - y) * wy + (wy ? 0 : Math.max(0, y - m.clientY) * 0.25)) / far)) }; }, () => {
      const p = held.current?.p ?? 0;
      held.current = null;
      if (p > 0.45) onOpen(layer + 1);
    });
  };

  const geo = (id: string) => model.geo.get(id);
  const mat = (k: Kind, id: string) => made.own.get(`${k} ${id}`) ?? made.mats[k];
  const through = () => null;
  const picked = look.view === "alone" ? region.muscles.find((m) => m.id === look.muscle)! : null;
  return (
    <group ref={spin} renderOrder={50}>
      {/* Every group says 50: a group inside starts over at 0, which would put it behind the backdrop. */}
      <mesh ref={behind} material={made.back} renderOrder={-10} frustumCulled={false} raycast={() => null}><planeGeometry args={[2, 2]} /></mesh>
      <group ref={lean} renderOrder={50} rotation={[LEAN, 0, 0, "YXZ"]}>
        <Board />
        <group
          ref={closer}
          renderOrder={50}
          onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); turnByHand(e.nativeEvent); } }}
          onClick={(e) => { e.stopPropagation(); const id = e.object.userData.pick as string | undefined; if (!id || e.delta > 5) return; if (look.view === "places") { if (id.startsWith("at ")) onPlace(id); } else onPick(id); }}
        >
          {region.bones.map((k) => <mesh key={k} geometry={geo(k)} material={mat("bone", k)} />)}
          {layers && region.under.map((k) => <mesh key={k} geometry={geo(k)} material={k === "liver" || k === "artery" || k === "vein" ? made.mats[k] : made.mats.gut} />)}
          {layers && region.whole.map((k) => <mesh key={k} geometry={geo(k)} material={k.startsWith("skin") ? made.mats.skin : k.startsWith("at ") ? made.mats.tendon : made.mats.muscle} raycast={through} />)}
          {/* A folded layer is drawn where it went, but a click tests where it was: so it lets clicks through. */}
          {layers && region.layers.map((l, i) => <mesh key={l.id} geometry={geo(l.part)} material={made.layer[i]} userData={{ pick: l.id }} raycast={i < open ? through : THREE.Mesh.prototype.raycast} />)}
          {picked && <mesh geometry={geo(region.layers.find((l) => l.muscle === picked.id)!.part)} material={look.view === "alone" && look.ends ? made.mats.faint : made.mats.muscle} renderOrder={2} />}
          {picked && look.view === "alone" && look.ends && [...picked.origin.map((id) => [id, "origin"] as const), ...picked.insertion.map((id) => [id, "insertion"] as const)].map(([id, k]) => <mesh key={id} geometry={geo(id)} material={mat(k, id)} />)}
          {look.view === "places" && region.places.map(({ id }) => <mesh key={id} geometry={geo(id)} material={look.chosen.includes(id) ? mat(look.origin ? "origin" : "insertion", id) : mat("place", id)} userData={{ pick: id }} onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }} />)}
        {layers && !done && (
          <group ref={handle} renderOrder={50} onPointerDown={take} onPointerOver={() => { document.body.style.cursor = "grab"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
            <mesh renderOrder={8}><sphereGeometry args={[0.0085, 20, 14]} /><meshBasicMaterial color="#ffc24a" depthTest={false} transparent toneMapped={false} /></mesh>
            <mesh ref={ring} renderOrder={8}><ringGeometry args={[0.0135, 0.0165, 40]} /><meshBasicMaterial color="#fff2cf" depthTest={false} transparent toneMapped={false} side={THREE.DoubleSide} /></mesh>
            {/* Room for a finger. */}
            <mesh><sphereGeometry args={[0.03, 10, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
          </group>
        )}
        </group>
      </group>
    </group>
  );
}

/** The steel board the body leans on, with a raised rim. From behind it isn't drawn, so it never hides the back. */
function Board() {
  const made = useMemo(() => {
    const box = (w: number, h: number, r: number) => { const s = new THREE.Shape(); s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false); s.lineTo(w, h - r); s.absarc(w - r, h - r, r, 0, Math.PI / 2, false); s.lineTo(-w + r, h); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-w, -h + r); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false); return s; };
    const rim = box(0.31, 0.25, 0.035); rim.holes.push(box(0.298, 0.238, 0.025));
    return { plate: new THREE.ShapeGeometry(box(0.304, 0.244, 0.03)), rim: new THREE.ExtrudeGeometry(rim, { depth: 0.016, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 }) };
  }, []);
  useEffect(() => () => { made.plate.dispose(); made.rim.dispose(); }, [made]);
  return (
    <group renderOrder={50} position={[0.02, 0.02, -0.13]}>
      <mesh geometry={made.plate} raycast={() => null}><meshStandardMaterial color="#74868f" metalness={0.4} roughness={0.8} transparent forceSinglePass /></mesh>
      <mesh geometry={made.rim} raycast={() => null}><meshStandardMaterial color="#b9cad2" metalness={0.85} roughness={0.3} transparent forceSinglePass /></mesh>
    </group>
  );
}
