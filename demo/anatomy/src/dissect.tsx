import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { follow } from "@/app/ui/labs/shell/hologram/follow";
import { turnByHand, turnWithTable } from "@/app/ui/labs/shell/hologram/turntable";
import { BACK, Cadaver, placeOf, Steel } from "./cadaver";
import { marks, type Mark } from "./labels";
import type { Model } from "./model";
import type { Region } from "./regions";
import { backdrop, fade, flat, folded, glow, setFold, setMotion, setPart, showEnds, showFat, tissue, type Kind } from "./tissue";

// The body on the table, and one region of it close up: its layers fold back one at a time by
// their handle, one muscle can be looked at by itself with its attachments on
// the bones, and it can be seen working.

export type Look = { view: "layers"; } | { view: "alone"; muscle: string; ends: boolean; through: boolean; names?: boolean } | { view: "places"; chosen: string[]; origin: boolean };
export type DissectProps = {
  region: Region;
  look: Look;
  body: Model;
  /** The names, on or off; and, over the layers, where the muscles start and end. */
  labels: boolean;
  colors: boolean;
  onRegion: (id: string, name: string) => void;
  regions: readonly Region[];
  /** Zoomed in: the room is gone and the region fills the screen. */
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
/** All of a muscle, also what stays under the skin when it is folded away. */
const shapeOf = (l: Region["layers"][number]) => l.full ?? l.part;
/** Where the flight between the whole body and a region is, 0 to 1: kept when the region changes. */
export const flight = { t: 0 };
const aim = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
const A = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() }, B = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), euler = new THREE.Euler(0, 0, 0, "YXZ"), turn = new THREE.Quaternion(), spot = new THREE.Vector3(), face = new THREE.Vector3();
/** The body lying across the table, head to the right, its left arm nearest the student: from its millimeters to the room. */
const LYING = 0.00058, lying = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).scale(new THREE.Vector3(LYING, LYING, LYING)).multiply(new THREE.Matrix4().makeTranslation(0, -780, -BACK));
/** Moves the whole of `lying` to where it rests: just over the hologram table. */
const REST_AT = new THREE.Vector3(0, -0.2, 0);
const LEAN = -0.62, still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Dissect({ model, at, region, look, zoomed, open, onOpen, work, onPick, onPlace, body, labels, colors, onRegion, regions }: { model: Model | null; at: [number, number, number] } & DissectProps) {
  const spin = useRef<THREE.Group>(null), handle = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null);
  const held = useRef<{ layer: number; p: number } | null>(null);
  const behind = useRef<THREE.Mesh>(null), fly = useRef<THREE.Group>(null), steel = useRef<THREE.Group>(null), deck = useRef<THREE.Group>(null), inside = useRef<THREE.Group>(null), skin = useRef<THREE.Group>(null);
  /** Where the close view has eased to: how big, how far round, its middle, and the turn to the side. */
  const near_ = useRef({ k: 1, turned: 0, at: new THREE.Vector3(), side: 0 });
  const [close, setClose] = useState(flight.t > 0.02);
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
    return { folds, mats, own, place: placeOf(region), back: backdrop(), layer: region.layers.map((l, i) => tissue(l.muscle ? "muscle" : "skin", folds[i])) };
  }, [region]);
  useEffect(() => { resetOpened(region.layers.length); return () => { setMotion(null, 0, region); for (const m of [made.back, ...made.layer, ...Object.values(made.mats), ...made.own.values()]) m.dispose(); }; }, [made, region]);

  const layers = look.view === "layers";
  const top = Math.min(open, region.layers.length - 1), done = open >= region.layers.length;
  const near = look.view === "alone" ? shapeOf(region.layers.find((l) => l.muscle === look.muscle)!) : null;
  const turned = (look.view === "alone" ? region.layers.find((l) => l.muscle === look.muscle)!.turn : layers ? region.layers[top].turn : 0) ?? 0;
  useFrame((state, dt) => {
    region.layers.forEach((l, i) => {
      const goal = held.current?.layer === i ? held.current.p : i < open ? 1 : 0, was = opened.now[i] ?? 0;
      const p = still() ? goal : was + (goal - was) * (1 - Math.exp(-Math.min(dt, 0.05) * (held.current?.layer === i ? 22 : 3.4)));
      opened.now[i] = Math.abs(p - goal) < 0.002 ? goal : p;
      if (!l.muscle) showFat(made.layer[i], Math.min(1, opened.now[i] * 12));
      setFold(made.folds[i], l.fold, opened.now[i], region, l.fold.kind === "round" ? (region.layers.length - 1 - i) * 0.014 : 0);
    });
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
    // The flight: from the whole body on the table to this region, which ends upright and close.
    const slow = Math.min(dt, 0.05), v = near_.current, w0 = window.innerWidth < 640, ease = (r: number) => (still() ? 1 : 1 - Math.exp(-slow * r));
    if (model) flight.t = still() ? (zoomed ? 1 : 0) : THREE.MathUtils.clamp(flight.t + (zoomed ? slow : -slow) / 1.7, 0, 1);
    const z = s(flight.t), b = near && model ? model.geo.get(near)!.boundingBox! : null, k = b ? THREE.MathUtils.clamp(0.4 / Math.max(b.max.y - b.min.y, b.max.x - b.min.x), 1, 1.25) : 1;
    v.k += (k - v.k) * ease(4); v.turned += (THREE.MathUtils.degToRad(turned) - v.turned) * ease(4);
    v.at.lerp(aim.set(b ? -((b.min.x + b.max.x) / 2) * k * 0.6 : 0, b ? -((b.min.y + b.max.y) / 2) * k - 0.02 : -0.028, 0), ease(4));
    v.side += ((motion?.from && w.t < 2.9 ? THREE.MathUtils.degToRad(motion.from) : 0) - v.side) * ease(3.4);
    if (spin.current && fly.current && steel.current) {
      turnWithTable(spin.current); spin.current.position.set(at[0] * (w0 ? 0 : 1), at[1], at[2]);
      const big = w0 ? 1.12 : 1.24;
      turn.setFromEuler(euler.set(LEAN, v.side, 0));
      // Close up: leaned back, a step nearer, and turned over when it's the back's turn.
      B.p.copy(v.at).multiplyScalar(big).applyQuaternion(turn).add(aim.set(w0 ? 0 : -0.045, w0 ? 0 : -0.055, 0));
      B.q.copy(turn).multiply(A.q.setFromAxisAngle(UP, v.turned)); B.s.copy(one).multiplyScalar(v.k * big);
      m0.copy(lying).multiply(m1.copy(made.place).invert()).decompose(A.p, A.q, A.s);
      A.p.add(REST_AT); if (w0) { A.s.multiplyScalar(0.62); A.p.sub(REST_AT).multiplyScalar(0.62).add(REST_AT); }
      const f = fly.current, grow = Math.exp(THREE.MathUtils.lerp(Math.log(A.s.x), Math.log(B.s.x), z));
      f.position.lerpVectors(A.p, B.p, z); f.quaternion.slerpQuaternions(A.q, B.q, z); f.scale.setScalar(grow);
      // The table stays under the body, also when it's turned over.
      const over = (1 - Math.cos(v.turned)) / 2;
      steel.current.rotation.y = -v.turned * (z > 0 ? 1 : 0);
      steel.current.position.set(0, 0, 0);
      deck.current?.position.set(0, 0, THREE.MathUtils.lerp(BACK, 2 * region.on.at[2] - 256, over));
      fade(made.back, Math.min(1, z * 1.3));
      if (behind.current) behind.current.visible = z > 0.004;
      if (inside.current) inside.current.visible = z > 0.02;
      if (z > 0.02 !== close) setClose(z > 0.02);
      if (skin.current) skin.current.visible = pull + bent < 0.02 || layers;
    }
    glow(made.mats.muscle, pull * 0.4);
    glow(made.mats.faint, pull * 0.5);
    const tint = look.view === "alone" ? look.ends : layers && colors;
    for (const m of [made.mats.muscle, made.mats.faint, ...made.layer]) showEnds(m, THREE.MathUtils.lerp(m.uniforms.uEnds.value as number, tint ? 1 : 0, ease(9)));
    // Where each name's place is on the screen now.
    if (!fly.current) return;
    const list: Mark[] = [], dom = state.gl.domElement, put = (text: string, p: THREE.Vector3, out: THREE.Vector3 | null, more: Partial<Mark> = {}) => {
      face.copy(out ?? p).setY(0).transformDirection(fly.current!.matrixWorld);
      const away = out !== null && face.dot(spot.copy(state.camera.position).sub(aim.copy(p).applyMatrix4(fly.current!.matrixWorld)).normalize()) < 0.05;
      spot.copy(p).applyMatrix4(fly.current!.matrixWorld).project(state.camera);
      list.push({ text, x: ((spot.x + 1) / 2) * dom.clientWidth, y: ((1 - spot.y) / 2) * dom.clientHeight, hidden: away || spot.z > 1, ...more });
    };
    if (flight.t < 0.02) for (const r of regions) put(r.name, new THREE.Vector3(...r.on.at).add(aim.set(0, 0, r.id === "abs" ? 110 : 50)).applyMatrix4(made.place), null, { onClick: () => onRegion(r.id, r.name) });
    else if (labels && flight.t > 0.98 && pull + bent < 0.02) {
      if (layers) for (const l of region.labels) { if (open < l.from || open > l.to || held.current) continue; const p = new THREE.Vector3(...l.at).sub(new THREE.Vector3(...region.center)).multiplyScalar(region.scale); put(l.text, p, p.clone()); }
      if (look.view === "alone") {
        const m = region.muscles.find((x) => x.id === look.muscle)!;
        if (look.names !== false) put(m.name, model!.middle.get(near!)!, null);
        if (look.ends && look.names !== false) for (const [ids, tone] of [[m.origin, "origin"], [m.insertion, "insertion"]] as const) for (const id of ids) put(region.places.find((x) => x.id === id)!.name, model!.middle.get(id)!, null, { tone });
      }
    }
    marks.now = list;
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
    const fold = region.layers[layer].fold, facing = Math.cos(THREE.MathUtils.degToRad(turned)), side = (deg: number) => Math.sin(THREE.MathUtils.degToRad(deg)), wx = fold.kind === "round" ? facing * Math.sign(side(fold.to) - side(fold.from)) : -fold.along[0] * facing, wy = fold.kind === "round" ? 0 : fold.along[1];
    held.current = { layer, p: 0 };
    follow(e.nativeEvent, (m) => { held.current = { layer, p: Math.min(1, Math.max(0, ((m.clientX - x) * wx + (m.clientY - y) * wy + (wy ? 0 : Math.max(0, y - m.clientY) * 0.25)) / far)) }; }, () => {
      const p = held.current?.p ?? 0;
      held.current = null;
      if (p > 0.45) onOpen(layer + 1);
    });
  };

  const geo = (id: string) => model!.geo.get(id);
  const mat = (k: Kind, id: string) => made.own.get(`${k} ${id}`) ?? made.mats[k];
  const through = () => null;
  const picked = look.view === "alone" ? region.muscles.find((m) => m.id === look.muscle)! : null;
  return (
    <group ref={spin} renderOrder={50}>
      {/* Every group says 50: a group inside starts over at 0, which would put it behind the backdrop. */}
      <mesh ref={behind} material={made.back} renderOrder={-10} frustumCulled={false} raycast={() => null}><planeGeometry args={[2, 2]} /></mesh>
      <group ref={fly} renderOrder={50}>
        <group ref={steel} renderOrder={50}><group renderOrder={50} matrixAutoUpdate={false} matrix={made.place}><group ref={deck} renderOrder={50}><Steel /></group></group></group>
        <group ref={skin} renderOrder={50} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); turnByHand(e.nativeEvent); } }}>
          <group renderOrder={50} matrixAutoUpdate={false} matrix={made.place}><Cadaver model={body} region={region} open={close && !!model} cut={open > 0} only={layers ? "body" : "outline"} pick={close || zoomed ? null : (id) => onRegion(id, regions.find((r) => r.id === id)!.name)} /></group>
        </group>
        {model && <group
          ref={inside}
          renderOrder={50}
          onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); turnByHand(e.nativeEvent); } }}
          onClick={(e) => { e.stopPropagation(); const id = e.object.userData.pick as string | undefined; if (!id || e.delta > 5) return; if (look.view === "places") { if (id.startsWith("at ")) onPlace(id); } else onPick(id); }}
        >
          {region.bones.map((k) => <mesh key={k} geometry={geo(k)} material={mat("bone", k)} />)}
          {layers && region.under.map((k) => <mesh key={k} geometry={geo(k)} material={k.startsWith("deep") ? made.mats.muscle : k === "liver" || k === "artery" || k === "vein" ? made.mats[k] : made.mats.gut} />)}
          {layers && region.whole.map((k) => <mesh key={k} geometry={geo(k)} material={k.startsWith("skin") ? made.mats.skin : k.startsWith("at ") ? made.mats.tendon : made.mats.muscle} raycast={through} />)}
          {layers && colors && region.layers[top].muscle && !done && (() => { const m = region.muscles.find((x) => x.id === region.layers[top].muscle)!; return [...m.origin.map((id) => [id, "origin"] as const), ...m.insertion.map((id) => [id, "insertion"] as const)].map(([id, k]) => <mesh key={`${k} ${id}`} geometry={geo(id)} material={mat(k, id)} raycast={through} />); })()}
          {/* A folded layer is drawn where it went, but a click tests where it was: so it lets clicks through. */}
          {layers && region.layers.map((l, i) => <mesh key={l.id} geometry={geo(l.part)} material={made.layer[i]} userData={{ pick: l.id }} raycast={i < open ? through : THREE.Mesh.prototype.raycast} />)}
          {picked && <mesh geometry={geo(shapeOf(region.layers.find((l) => l.muscle === picked.id)!))} material={look.view === "alone" && look.through ? made.mats.faint : made.mats.muscle} renderOrder={2} />}
          {picked && look.view === "alone" && look.ends && [...picked.origin.map((id) => [id, "origin"] as const), ...picked.insertion.map((id) => [id, "insertion"] as const)].map(([id, k]) => <mesh key={id} geometry={geo(id)} material={mat(k, id)} />)}
          {look.view === "places" && region.places.map(({ id }) => <mesh key={id} geometry={geo(id)} material={look.chosen.includes(id) ? mat(look.origin ? "origin" : "insertion", id) : mat("place", id)} userData={{ pick: id }} onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }} />)}
        {layers && close && !done && (
          <group ref={handle} renderOrder={50} onPointerDown={take} onPointerOver={() => { document.body.style.cursor = "grab"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
            <mesh renderOrder={8}><sphereGeometry args={[0.0085, 20, 14]} /><meshBasicMaterial color="#ffc24a" depthTest={false} transparent toneMapped={false} /></mesh>
            <mesh ref={ring} renderOrder={8}><ringGeometry args={[0.0135, 0.0165, 40]} /><meshBasicMaterial color="#fff2cf" depthTest={false} transparent toneMapped={false} side={THREE.DoubleSide} /></mesh>
            {/* Room for a finger. */}
            <mesh><sphereGeometry args={[0.03, 10, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
          </group>
        )}
        </group>}
      </group>
    </group>
  );
}
