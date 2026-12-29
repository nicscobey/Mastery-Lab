import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { follow } from "../shell/hologram/follow";
import { usePick } from "../shell/pick";
import { BACK, Cadaver, FRONT, joinSkin, layArms, placeOf, reachOf, Steel, toBody, UNPACK } from "./cadaver";
import { marks, type Mark } from "./labels";
import { SIDES, sideOf } from "@/lib/labs/dissection/sides";
import type { Model } from "./body-model";
import { nameOf, type Fold, type Region } from "@/lib/labs/dissection/region";
import type { OnTable } from "@/lib/labs/dissection/regions";
import { bestView, lens, listen, lookByHand, sight, wear, wholePicture } from "./sight";
import { attend, backdrop, fade, flat, folded, glow, goAway, setClear, setLeg, setCloths, setFold, setMotion, setPart, setSettled, settle, showEnds, showFat, tissue, type Kind } from "./tissue";

// The body on the table, and one region of it close up: its layers fold back one at a time by
// their handle and go out of the way, one muscle can be looked at by itself with its attachments on
// the bones, and it can be seen working. The view turns any way round it (sight.ts), and never by itself.

export type Look = { view: "layers"; } | { view: "alone"; muscle: string; ends: boolean; through: boolean; names?: boolean } | { view: "places"; chosen: string[]; origin: boolean }
  /** A set of bones, where they sit in the body; and one of them in the hand, with all its key parts in gold, or only the one that's `lit`. */
  | { view: "skeleton" } | { view: "bone"; bone: string; parts: boolean; lit: string | null; names: boolean };
export type DissectProps = {
  region: Region;
  look: Look;
  body: Model;
  /** The names, on or off; and, over the layers, where the muscles start and end. */
  labels: boolean;
  colors: boolean;
  /** A part of the body was chosen: any that has a region, also one that isn't offered now. */
  onRegion: (id: string) => void;
  /** The regions offered: their names are on the whole body. */
  regions: readonly Region[];
  /** Zoomed in: the room is gone and the region fills the screen. */
  zoomed: boolean;
  /** How many layers are open. */
  open: number;
  onOpen: (n: number) => void;
  /** The muscle that's working, if one is: counts up to play it again. `on`: over and over, until it's stopped. */
  work: { muscle: string; seq: number; on?: boolean } | null;
  onPick: (layer: string) => void;
  onPlace: (id: string) => void;
  /** The body has been turned over: its back is up. */
  flip: boolean;
  /** Which body it is, and how it lies. */
  person: OnTable;
  /** Whether the layer to peel next is on the far side, as it's seen now. */
  onFar: (far: boolean) => void;
  /** Everything but the layer to peel next goes quiet. */
  dim: boolean;
  /** What's pointed at, by the mouse, a tap or Tab; and whether its name may be shown. */
  pointed: string | null;
  onPoint: (id: string | null) => void;
  naming: boolean;
};
/** How far each layer is open now, for the picture and for tests. */
export const opened = { now: [] as number[] };
const resetOpened = (n: number) => { opened.now = new Array(n).fill(0); };
/** All of a muscle, also what stays under the skin when it is folded away. */
const shapeOf = (l: Region["layers"][number]) => l.full ?? l.part;
/** Where the flight between the whole body and a region is, 0 to 1: kept when the region changes. */
export const flight = { t: 0 };
const REST = new THREE.Vector3(), MIDDLE = new THREE.Vector2(), ray = new THREE.Raycaster(), ONE = new THREE.Matrix4(), m2 = new THREE.Matrix4(), m3 = new THREE.Matrix4();
const aim = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const A = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() }, B = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), euler = new THREE.Euler(0, 0, 0, "YXZ"), turn = new THREE.Quaternion(), spun = new THREE.Quaternion(), spot = new THREE.Vector3(), face = new THREE.Vector3();
/** The body lying across the table, head to the right, its left arm nearest the student: from its millimeters to the room. */
const LYING = 0.00058, lying = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).scale(new THREE.Vector3(LYING, LYING, LYING)).multiply(new THREE.Matrix4().makeTranslation(0, -780, -BACK));
/** Moves the whole of `lying` to where it rests: just over the hologram table. */
const REST_AT = new THREE.Vector3(0, -0.2, 0);
const LEAN = -0.62, ROUND = new THREE.Vector3(0, 0, (FRONT + BACK) / 2), still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** From the handle toward where the layer stays joined, a little way, in the region's own units. */
function wayOf(fold: Fold, at: THREE.Vector3, region: Region) {
  if (fold.kind === "flat") return new THREE.Vector3(...fold.along).multiplyScalar(-0.03);
  const z = (fold.middle - region.center[2]) * region.scale, way = Math.sign(fold.to - fold.from);
  return new THREE.Vector3(at.z - z, 0, -(at.x + region.center[0] * region.scale)).setLength(0.03 * way);
}

export function Dissect({ model, at, region, look, zoomed, open, onOpen, work, onPick, onPlace, body, labels, colors, onRegion, regions, flip, dim, pointed, onPoint, naming, person, onFar }: { model: Model | null; at: [number, number, number] } & DissectProps) {
  const { lies } = person;
  const spin = useRef<THREE.Group>(null), handle = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null);
  const held = useRef<{ layer: number; p: number } | null>(null);
  const pull = useRef(new THREE.Vector2(1, 0)), tapped = useRef<string | null>(null), shapes = useRef<(THREE.Mesh | null)[]>([]), gone = useRef<number[]>([]);
  const behind = useRef<THREE.Mesh>(null), fly = useRef<THREE.Group>(null), steel = useRef<THREE.Group>(null), around = useRef<THREE.Group>(null), seen = useRef(1), far = useRef(false), inside = useRef<THREE.Group>(null), skin = useRef<THREE.Group>(null);
  /** How far over the body is turned, and the layer being worked on. */
  const near_ = useRef({ turned: 0, facing: 0 });
  const dom = useThree((s) => s.gl.domElement);
  useEffect(() => { const stop = listen(dom); return () => { stop(); wholePicture(); }; }, [dom]);
  useEffect(() => { if (zoomed) bestView(); }, [zoomed]);
  const set = !!region.set, held_ = look.view === "bone" ? look.bone : null, asks = look.view === "bone" && !look.parts ? look.lit : null;
  // Picking a bone up, putting it back, or going on to a question about another part shows it whole, from its best side.
  useEffect(() => { if (zoomed && set) bestView(); }, [zoomed, set, held_, asks]);
  const showing = region.set?.find((b) => b.id === held_)?.from;
  /** Where each key part's name points: on the part itself, where it's seen from the student's side. `out` is the side that shows it best. */
  const spots = useMemo(() => new Map(!model || !set ? [] : region.places.map(({ id }) => {
    const p = model.parts.find((x) => x.id === id)!, see = p.see!.map((q) => q && new THREE.Vector3(...q));
    return [id, { see, at: see[p.best!]!, out: new THREE.Vector3(...SIDES[p.best!]) }] as const;
  })), [model, set, region]);
  const sideNow = useRef(-1), shut = useRef(false);
  const [close, setClose] = useState(flight.t > 0.02);
  const lastShape = useRef(""), refit = useRef(0);
  const played = useRef({ seq: 0, t: 99 });
  const made = useMemo(() => {
    const folds = region.layers.map(() => flat());
    const mats = Object.fromEntries((["skin", "muscle", "bone", "gut", "liver", "origin", "insertion", "place", "chosen", "faint", "tendon", "artery", "vein"] as Kind[]).map((k) => [k, tissue(k)])) as Record<Kind, THREE.ShaderMaterial>;
    // Bones and the places on them move as whole pieces, so each has its own.
    const own = new Map<string, THREE.ShaderMaterial>();
    for (const id of region.bones) own.set(`bone ${id}`, tissue("bone"));
    const under = new Map(region.under.map((id) => [id, tissue(id.startsWith("deep") ? "muscle" : id === "liver" || id === "artery" || id === "vein" ? id : "gut")]));
    for (const { id } of region.places) for (const k of ["origin", "insertion", "place"] as const) own.set(`${k} ${id}`, tissue(k));
    // Places that touch each other are told apart by a lighter and a darker gold.
    region.places.forEach(({ id }, i) => { if (region.back && i % 2) glow(own.get(`place ${id}`)!, -0.02); });
    return { folds, mats, own, under, place: placeOf(region), toBody: toBody(region), back: backdrop(), layer: region.layers.map((l, i) => tissue(l.muscle ? "muscle" : "skin", folds[i])) };
  }, [region]);
  useEffect(() => { resetOpened(region.layers.length); return () => { setMotion(null, 0, region); for (const m of [made.back, ...made.layer, ...Object.values(made.mats), ...made.own.values(), ...made.under.values()]) m.dispose(); }; }, [made, region]);

  // Its skin meets the skin round it, also once the body has been turned over and the arms reach forward.
  useMemo(() => { if (model && !region.set) joinSkin(body, region, [...region.layers.filter((l) => !l.muscle).map((l) => l.part), ...region.whole.filter((k) => k.startsWith("skin"))].map((k) => model.geo.get(k)!)); }, [model, body, region]);

  // The room and the hologram table let the pointer through: a drag here moves the view, and doesn't turn the table underneath.
  useEffect(() => {
    const quiet: THREE.Object3D[] = [];
    for (let o: THREE.Object3D | null = spin.current; o?.parent; o = o.parent) for (const x of o.parent.children) if (x !== o) x.traverse((y) => { if (!Object.hasOwn(y, "raycast")) { y.raycast = () => {}; quiet.push(y); } });
    return () => { for (const o of quiet) delete (o as Partial<THREE.Object3D>).raycast; };
  }, []);

  const layers = look.view === "layers";
  const top = Math.min(open, region.layers.length - 1), done = open >= region.layers.length;
  const near = held_ ?? (look.view === "alone" ? shapeOf(region.layers.find((l) => l.muscle === look.muscle)!) : null);
  const alone = look.view === "alone" ? region.layers.findIndex((l) => l.muscle === look.muscle) : -1;
  /** How far round the limb each layer is taken hold of (radians from the front): the side to see it from. */
  const round = useMemo(() => region.layers.map((l) => {
    const mid = region.layers.map((x) => x.fold).find((f) => f.kind === "round");
    return Math.atan2(l.grip[0] - region.center[0], l.grip[2] - (mid?.kind === "round" ? mid.middle : region.center[2]));
  }), [region]);
  useFrame((state, dt) => {
    const slow = Math.min(dt, 0.05), v = near_.current, phone = window.innerWidth < 640, ease = (r: number) => (still() ? 1 : 1 - Math.exp(-slow * r));
    region.layers.forEach((l, i) => {
      const goal = held.current?.layer === i ? held.current.p : i < open ? 1 : 0, was = opened.now[i] ?? 0;
      const p = still() ? goal : was + (goal - was) * (1 - Math.exp(-slow * (held.current?.layer === i ? 22 : 3.4)));
      opened.now[i] = Math.abs(p - goal) < 0.002 ? goal : p;
      if (!l.muscle) showFat(made.layer[i], Math.min(1, opened.now[i] * 12));
      setFold(made.folds[i], l.fold, opened.now[i], region, l.fold.kind === "round" ? (region.layers.length - 1 - i) * 0.014 : 0);
      // Folded back, it leaves: nothing hangs beside the region while the next one is worked on.
      const g = gone.current[i] ?? 0, away = i < open && opened.now[i] > 0.93 ? 1 : 0;
      gone.current[i] = still() ? away : THREE.MathUtils.clamp(g + (away ? slow : -slow * 2) / 0.45, 0, 1);
      goAway(made.layer[i], gone.current[i]);
      const shape = shapes.current[i]; if (shape) shape.visible = gone.current[i] < 1;
    });
    // A muscle working: it shortens, holds, and lets go.
    const w = played.current;
    if (work && work.seq !== w.seq) { w.seq = work.seq; w.t = 0; }
    w.t += slow; if (work?.on && w.t > 4.4) w.t = 0.15;
    const s = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
    const motion = work ? region.muscles.find((m) => m.id === work.muscle)!.motion : null;
    const pulled = !motion ? 0 : motion.undo ? s((w.t - 1.5) / 0.9) * (1 - s((w.t - 2.9) / 0.6)) : s((w.t - 0.35) / 1.1) * (1 - s((w.t - 2.5) / 1.1));
    const bent = motion?.undo ? s((w.t - 0.2) / 0.9) * (1 - s((w.t - 1.5) / 0.9)) : pulled;
    setMotion(motion, bent, region);
    for (const [id, m] of made.own) setPart(m, id.slice(id.indexOf(" ") + 1), motion);

    v.facing = alone >= 0 ? alone : layers ? top : 0;
    const layer = region.layers[v.facing], ownBack = layers || alone >= 0 ? layer.turn === 180 : false, chosen = look.view === "bone" && look.lit ? spots.get(look.lit) : undefined;

    // The flight: from the whole body on the table to this region, which ends upright and close.
    const was = flight.t;
    if (model) flight.t = still() ? (zoomed ? 1 : 0) : THREE.MathUtils.clamp(flight.t + (zoomed ? slow : -slow) / 1.7, 0, 1);
    const z = s(flight.t), big = phone ? 1.4 : 1.24;
    v.turned += ((flip ? Math.PI : 0) - v.turned) * ease(3.6);
    const rolledBy = (1 - Math.cos(v.turned)) / 2, camera = state.camera as THREE.PerspectiveCamera;
    const rolled = spun.setFromAxisAngle(UP, v.turned).clone(), rest = REST.set(phone ? 0 : -0.045, phone ? -0.07 : -0.055, 0);
    /** What the view turns round: another point, without anything moving on the screen. */
    const turnRound = (p: THREE.Vector3) => { sight.at.add(aim.copy(p).sub(sight.pivot).multiplyScalar(big).applyQuaternion(turn.copy(sight.q).multiply(rolled))); sight.pivot.copy(p); };
    if (sight.ask && (model || was === 0)) {
      // The best view: the layer's own side of the limb, a little toward the front. The button turns the body over too, if that's where the layer is. An arm with its skin on is seen from the front: from the inner side the chest and hips, still whole, would hide it.
      const side = round[v.facing] - (ownBack ? Math.PI : 0), yaw = (!layers && alone < 0) || (layers && (done || (region.onArm && open === 0))) ? 0 : THREE.MathUtils.clamp(-Math.atan2(Math.sin(side), Math.cos(side)) * 0.6, -0.8, 0.8);
      const b = near && model ? model.geo.get(near)!.boundingBox! : null;
      // A key part of a bone: from the side it faces, a little above or below if it faces that way.
      const from = chosen?.out ?? (showing ? aim.set(...showing).normalize() : null);
      if (from) sight.to.setFromEuler(euler.set(LEAN + Math.asin(THREE.MathUtils.clamp(from.y, -1, 1)) * (chosen ? 0.6 : 1), 0, 0)).multiply(spun.setFromAxisAngle(UP, -Math.atan2(from.x, from.z) - (flip ? Math.PI : 0)));
      else sight.to.setFromEuler(euler.set(LEAN, 0, 0)).multiply(spun.setFromAxisAngle(UP, yaw));
      wholePicture();
      if (b && set && spin.current?.parent) {
        // A bone fills the free part of the picture, however small it is. On a phone that's between the buttons and Salty.
        const size = 1 / THREE.MathUtils.clamp((phone ? 0.25 : 0.55) / Math.max(b.max.y - b.min.y, b.max.x - b.min.x, b.max.z - b.min.z), 1, 14), p = spin.current.parent.localToWorld(aim.set(at[0] * (phone ? 0 : 1), at[1], at[2]).add(rest)).project(camera);
        const x = lens.x + p.x * lens.size, y = lens.y + p.y * lens.size;
        Object.assign(lens.to, { size, x: x - (phone ? 0 : x) * size, y: y - (phone ? 0.36 : 0.06) * size });
      } else if (b) lens.to.size = 1 / THREE.MathUtils.clamp(0.36 / Math.max(b.max.y - b.min.y, b.max.x - b.min.x), 1, 2.2);
      const middle = b ? b.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0.024, 0);
      if (was < 0.05) { sight.q.copy(sight.to); sight.pivot.copy(middle); sight.at.copy(rest); } else turnRound(middle);
      sight.ask = false; sight.home = true;
    }
    if (sight.home) sight.at.lerp(rest, ease(4));
    sight.q.slerp(sight.to, ease(sight.home ? 4 : 18));
    sight.right.setFromMatrixColumn(camera.matrixWorld, 0); sight.up.setFromMatrixColumn(camera.matrixWorld, 1); sight.out.setFromMatrixColumn(camera.matrixWorld, 2);
    wear(camera, state.size.width, state.size.height, ease(sight.home ? 5 : 16));
    // The window changed size (a phone turned on its side): the best view is worked out again until the camera has come to rest, unless the student has moved it.
    const shapeNow = `${phone} ${(state.size.width / state.size.height).toFixed(2)}`;
    if (lastShape.current && lastShape.current !== shapeNow) refit.current = 2;
    refit.current = Math.max(0, refit.current - slow);
    if (refit.current && sight.home) sight.ask = true;
    lastShape.current = shapeNow;
    const f = fly.current;
    if (spin.current && f && steel.current && around.current) {
      spin.current.position.set(at[0] * (phone ? 0 : 1), at[1], at[2]);
      if (sight.grip) {
        // It turns round what's in the middle of the picture, once that's a close look; before that, round the whole region.
        sight.grip = false;
        if (lens.size > 0.72) turnRound(near && model ? model.geo.get(near)!.boundingBox!.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0.024, 0));
        else {
          ray.setFromCamera(MIDDLE.set(phone ? 0 : -0.2, phone ? 0.42 : 0), camera);
          const hit = inside.current ? ray.intersectObject(inside.current, true).find((h) => h.object.userData.id) : null;
          if (hit) turnRound(f.worldToLocal(hit.point.clone()));
        }
      }
      // From the body's millimeters to the region's own meters, the arms as they lie now; and the body on the table, rolled over about its own long line, lifted clear on the way.
      const P = m2.copy(made.place).multiply(m1.copy(region.onArm ? reachOf(lies, rolledBy) : ONE).invert());
      const F = m3.makeTranslation(0, 0, ROUND.z + 210 * Math.sin(v.turned)).multiply(m1.makeRotationY(v.turned)).multiply(m1.makeTranslation(0, 0, -ROUND.z));
      layArms(lies, rolledBy); setCloths(person);
      // An arm's skin goes along with the chest and the back until it's opened; then it's as stiff as the muscles under it, which stay hidden until then.
      const peeled = opened.now[0] ?? 0, along = region.onArm ? 1 - s(peeled * 3) : 1;
      shut.current = layers && !set && peeled === 0;
      setSettled(made.toBody, m1.copy(P).multiply(UNPACK));
      region.layers.forEach((l, i) => { if (!l.muscle) settle(made.layer[i], along); });
      settle(made.mats.skin, along);
      const inner = !(region.onArm && shut.current);
      region.layers.forEach((l, i) => { if (l.muscle) made.layer[i].visible = inner; });
      for (const m of [made.mats.muscle, made.mats.tendon, ...made.own.values(), ...made.under.values()]) m.visible = inner;
      around.current.matrix.copy(P); around.current.matrixWorldNeedsUpdate = true;
      steel.current.matrix.copy(P).multiply(m1.copy(F).invert()); steel.current.matrixWorldNeedsUpdate = true;
      m0.copy(lying).multiply(F).multiply(m1.copy(P).invert()).decompose(A.p, A.q, A.s);
      A.p.add(REST_AT); if (phone) { A.p.sub(REST_AT).multiplyScalar(0.62).add(REST_AT); A.s.multiplyScalar(0.62); }
      const grow = Math.exp(THREE.MathUtils.lerp(Math.log(A.s.x), Math.log(big), z));
      B.q.copy(sight.q).multiply(rolled); B.p.copy(sight.pivot).multiplyScalar(-big).applyQuaternion(B.q).add(sight.at);
      f.position.lerpVectors(A.p, B.p, z); f.quaternion.slerpQuaternions(A.q, B.q, z); f.scale.setScalar(grow);
    fade(made.back, Math.min(1, z * 1.3));
      if (behind.current) behind.current.visible = z > 0.004;
      if (inside.current) inside.current.visible = z > 0.02;
      // Going in to a set of bones, the body stays solid until the view is on its way, then only its outline is left.
      const from = set ? 0.4 : 0.02; if (z > from !== close) setClose(z > from);
      if (skin.current) skin.current.visible = (pulled + bent < 0.02 || layers) && !(held_ && z > 0.5);
      steel.current.visible = !(held_ && z > 0.5);
      f.updateMatrixWorld();
      // The table goes when it's seen edge on or from underneath.
      const eye = new THREE.Vector3().copy(camera.position).sub(spot.copy(sight.pivot).applyMatrix4(f.matrixWorld)).normalize();
      seen.current = THREE.MathUtils.lerp(1, s((face.set(0, 0, 1).transformDirection(steel.current.matrixWorld).dot(eye) - 0.08) / 0.3), z);
      // Once its skin is open, nothing of the rest of the body stands in front of the region. The belly only needs it from behind.
      const front = face.set(0, 0, 1).transformDirection(f.matrixWorld).dot(eye), open_ = region.clear ? 1 : s((0.2 - front) / 0.35);
      spot.set(0, 0, 0).applyMatrix4(f.matrixWorld).applyMatrix4(state.camera.matrixWorldInverse);
      setLeg(region.leg && z > 0.3 ? (region.leg === "upper" ? 2 : 1) : 0);
      setClear(spot, face.copy(UP).transformDirection(f.matrixWorld).transformDirection(state.camera.matrixWorldInverse), z > 0.5 && layers ? region.wide * region.scale * grow * open_ : 0, region.long * region.scale * grow, !region.clear, s((opened.now[0] ?? 0) * 3));
    }
    glow(made.mats.muscle, pulled * 0.4);
    glow(made.mats.faint, pulled * 0.5);
    const tint = look.view === "alone" ? look.ends : layers && colors;
    for (const m of [made.mats.muscle, made.mats.faint, ...made.layer]) showEnds(m, THREE.MathUtils.lerp(m.uniforms.uEnds.value as number, tint ? 1 : 0, ease(9)));
    // One thing at a time: the layer to peel next in full color, the rest quiet, and what's pointed at lit.
    const hush = layers && dim && !done && !!region.layers[top].muscle, e9 = ease(9), quiet = (id: string, by: number) => (hush && pointed !== id ? by : 0), on = (id: string) => (pointed === id ? 1 : 0);
    region.layers.forEach((l, i) => attend(made.layer[i], i === top || i < open ? 0 : quiet(l.id, 0.85), i < open ? 0 : on(l.id), e9));
    for (const [id, m] of made.under) attend(m, quiet(id, 0.85), on(id), e9);
    for (const id of region.bones) attend(made.own.get(`bone ${id}`)!, quiet(id, 0.55), on(id), e9);
    for (const { id } of region.places) for (const kind of ["origin", "insertion", "place"] as const) attend(made.own.get(`${kind} ${id}`)!, 0, look.view === "bone" && look.parts && look.lit === id ? 1 : on(id), e9);
    for (const m of [made.mats.muscle, made.mats.faint]) attend(m, 0, alone >= 0 ? on(region.layers[alone].id) : 0, e9);

    // Where each name's place is on the screen now.
    if (!f) return;
    const list: Mark[] = [], dom = state.gl.domElement;
    const put = (text: string, p: THREE.Vector3, out: THREE.Vector3 | null, more: Partial<Mark> = {}) => {
      face.copy(out ?? p); if (!set) face.setY(0);
      face.transformDirection(f.matrixWorld);
      const away = out !== null && face.dot(spot.copy(state.camera.position).sub(aim.copy(p).applyMatrix4(f.matrixWorld)).normalize()) < 0.05;
      spot.copy(p).applyMatrix4(f.matrixWorld).project(state.camera);
      list.push({ text, x: ((spot.x + 1) / 2) * dom.clientWidth, y: ((1 - spot.y) / 2) * dom.clientHeight, hidden: away || spot.z > 1 || Math.max(Math.abs(spot.x), Math.abs(spot.y)) > 1.02, ...more });
    };
    // Which side of the bone the student sees.
    if (set) { const d = f.worldToLocal(aim.copy(state.camera.position)).sub(model && held_ ? model.middle.get(held_)! : spot.set(0, 0, 0)).normalize(); sideNow.current = sideOf([d.x, d.y, d.z], sideNow.current); }
    const over = pointed && naming && flight.t > 0.98 ? nameOf(region, pointed) : null;
    if (flight.t < 0.02) for (const r of regions) put(r.name, new THREE.Vector3(...r.on.at).add(aim.set(0, 0, r.tag)).applyMatrix4(r.onArm ? reachOf(lies, rolledBy) : ONE).applyMatrix4(around.current!.matrix), null, { onClick: () => onRegion(r.id) });
    else if (labels && flight.t > 0.98 && pulled + bent < 0.02) {
      if (layers) for (const l of region.labels) { if (open < l.from || open > l.to || held.current || l.text === over) continue; const p = new THREE.Vector3(...l.at).sub(new THREE.Vector3(...region.center)).multiplyScalar(region.scale); put(l.text, p, p.clone(), { quiet: hush && l.text !== region.layers[top].name }); }
      if (look.view === "skeleton") for (const b of region.set!) if (nameOf(region, b.id) !== over) put(b.name, model!.middle.get(b.id)!, null, { onClick: () => onPick(b.id) });
      if (look.view === "bone" && look.names) for (const p of region.set!.find((b) => b.id === look.bone)!.parts) if ((look.parts || look.lit === p.id) && p.name !== over) { const s = spots.get(p.id)!, seen = s.see[sideNow.current]; if (seen) put(p.name, seen, null, { quiet: !!look.lit && look.lit !== p.id, onClick: () => onPick(p.id) }); }
      if (look.view === "alone") {
        const m = region.muscles.find((x) => x.id === look.muscle)!;
        if (look.names !== false) put(m.name, model!.middle.get(near!)!, null);
        if (look.ends && look.names !== false) for (const [ids, tone] of [[m.origin, "origin"], [m.insertion, "insertion"]] as const) for (const id of ids) put(region.places.find((x) => x.id === id)!.name, model!.middle.get(id)!, null, { tone });
      }
    }
    if (over && model && !sight.holding && pulled + bent < 0.02 && !list.some((m) => m.text === over)) {
      const l = region.layers.find((x) => x.id === pointed), written = layers ? region.labels.find((x) => x.text === over && open >= x.from && open <= x.to) : undefined;
      const p = written ? new THREE.Vector3(...written.at).sub(new THREE.Vector3(...region.center)).multiplyScalar(region.scale) : (spots.get(pointed!)?.see[sideNow.current] ?? spots.get(pointed!)?.at) ?? model.middle.get(l ? (layers ? l.part : shapeOf(l)) : pointed!);
      if (p) put(over, p, null, { over: true });
    }
    // How far the bone in the hand reaches across the screen, so that no name lies on it.
    marks.keep = null;
    if (held_ && model) {
      const p = model.geo.get(held_)!.getAttribute("position"), step = Math.max(1, Math.floor(p.count / 240)); let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < p.count; i += step) { const x = spot.fromBufferAttribute(p, i).applyMatrix4(f.matrixWorld).project(state.camera).x; lo = Math.min(lo, x); hi = Math.max(hi, x); }
      marks.keep = [((lo + 1) / 2) * dom.clientWidth, ((hi + 1) / 2) * dom.clientWidth];
    }
    marks.now = list; marks.pull = null;
    // Is the layer to work on, on the side that's seen? The card says so if not.
    if (set) {
      const is = !!chosen && flight.t > 0.98 && !chosen.see[sideNow.current];
      if (is !== far.current) { far.current = is; onFar(is); }
    } else if (flight.t > 0.98 && Math.abs(Math.sin(v.turned)) < 0.3) {
      const g = layer.grip, c = region.center, a = layers ? Math.atan2(g[0] - c[0], g[2] - c[2]) : round[v.facing];
      const way = face.set(Math.sin(a), 0, Math.cos(a)).transformDirection(f.matrixWorld).dot(spot.copy(camera.position).sub(layers ? aim.set(g[0] - c[0], g[1] - c[1], g[2] - c[2]).multiplyScalar(region.scale).applyMatrix4(f.matrixWorld) : aim.copy(sight.pivot).applyMatrix4(f.matrixWorld)).normalize());
      const is = way < (far.current ? 0.06 : 0.02); if (is !== far.current) { far.current = is; onFar(is); }
    }
    const h = handle.current;
    if (h && !done) {
      const l = region.layers[top], fold = made.folds[top], start = new THREE.Vector3(...l.grip).sub(new THREE.Vector3(...region.center)).multiplyScalar(region.scale);
      h.position.copy(folded(start.clone(), fold)).addScaledVector(fold.uN.value, 0.006);
      h.scale.setScalar(Math.pow(lens.size, 0.8));
      ring.current?.scale.setScalar(held.current ? 1 : 1 + 0.12 * Math.sin(state.clock.elapsedTime * 3.4));
      // Only while its side is the one that's seen.
      const mid = new THREE.Vector3(...l.grip).sub(new THREE.Vector3(...region.center)).setY(0).transformDirection(f.matrixWorld).dot(spot.copy(camera.position).sub(aim.copy(start).applyMatrix4(f.matrixWorld)).normalize());
      h.visible = flight.t > 0.98 && mid > 0.02;
      if (h.visible && !held.current) {
        // Which way to pull: toward where it stays joined, as it looks from here.
        const from = aim.copy(h.position).applyMatrix4(f.matrixWorld).project(state.camera).clone(), to = spot.copy(h.position).add(wayOf(l.fold, start, region)).applyMatrix4(f.matrixWorld).project(state.camera);
        const W = dom.clientWidth / 2, H = dom.clientHeight / 2; pull.current.set((to.x - from.x) * W, (from.y - to.y) * H).normalize();
        marks.pull = { x: (from.x + 1) * W, y: (1 - from.y) * H, dx: pull.current.x, dy: pull.current.y };
      }
    }
  });
  const take = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation(); onPoint(null);
    const x = e.nativeEvent.clientX, y = e.nativeEvent.clientY, far = Math.min(200, window.innerWidth * 0.36), layer = top, way = pull.current.clone();
    let moved = 0;
    held.current = { layer, p: 0 };
    follow(e.nativeEvent, (m, gone) => {
      // It needn't be a straight pull: anything that isn't the wrong way counts.
      const dx = m.clientX - x, dy = m.clientY - y, along = dx * way.x + dy * way.y;
      moved = Math.max(moved, gone);
      held.current = { layer, p: along < -0.35 * gone ? 0 : Math.min(1, Math.max(along, 0.7 * gone) / far) };
    }, (kept) => {
      const p = held.current?.p ?? 0;
      held.current = null;
      // A short pull is enough, and so is a click: it goes the rest of the way by itself.
      if (kept && (p > 0.2 || moved < 5)) onOpen(layer + 1);
    });
  };
  /** Pointing: the mouse lights what it's over; on a touch screen the first tap does, and a second goes closer. */
  const point = (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (e.nativeEvent.pointerType === "touch" || sight.holding || held.current) return; const id = (e.object.userData.id as string | undefined) ?? null; if (id !== pointed) { onPoint(id); document.body.style.cursor = e.object.userData.pick ? "pointer" : ""; } };
  const unpoint = (e: ThreeEvent<PointerEvent>) => { if (e.nativeEvent.pointerType !== "touch") { onPoint(null); document.body.style.cursor = ""; } };
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation(); if (e.delta > 5) return;
    const id = e.object.userData.id as string | undefined, pick = e.object.userData.pick as string | undefined, touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    if (touch && look.view !== "places" && id && (tapped.current !== id || pointed !== id)) { tapped.current = id; return onPoint(id); }
    if (!pick) return;
    if (look.view === "places") onPlace(pick); else onPick(pick);
  };

  const geo = (id: string) => model!.geo.get(id);
  const mat = (k: Kind, id: string) => made.own.get(`${k} ${id}`) ?? made.mats[k];
  const through = () => null;
  const picked = look.view === "alone" ? region.muscles.find((m) => m.id === look.muscle)! : null;
  return (
    <group ref={spin} renderOrder={50}>
      {/* Every group says 50: a group inside starts over at 0, which would put it behind the backdrop. */}
      <mesh ref={behind} material={made.back} renderOrder={-10} frustumCulled={false} raycast={() => null}><planeGeometry args={[2, 2]} /></mesh>
      {/* Close up, dragging beside the body moves the view too. */}
      {zoomed && <mesh position={[0, 0, -1.4]} onPointerDown={(e) => { if (e.button !== 1) { e.stopPropagation(); onPoint(null); lookByHand(e.nativeEvent); } }}><planeGeometry args={[9, 9]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} /></mesh>}
      <group ref={fly} renderOrder={50}>
        <group ref={steel} renderOrder={50} matrixAutoUpdate={false}><group renderOrder={50} position={[0, 0, BACK]}><Steel seen={seen} /></group></group>
        <group ref={skin} renderOrder={50}>
          <group ref={around} renderOrder={50} matrixAutoUpdate={false}><Cadaver model={body} region={region} open={close && !!model} shut={shut} cut={open > 0} only={layers || (set && !close) ? "body" : "outline"} pick={close || zoomed ? null : (id) => onRegion(regions.some((r) => r.id === id) ? id : (regions.find((r) => r.over?.includes(id))?.id ?? id))} />
            {!close && !zoomed && regions.map((r) => <Way key={r.id} region={r} />)}</group>
        </group>
        {model && <group
          ref={inside}
          renderOrder={50}
          onPointerDown={(e) => { if (zoomed && e.button !== 1) { e.stopPropagation(); lookByHand(e.nativeEvent); } }}
          onPointerMove={point} onPointerOut={unpoint} onClick={click}
        >
          {region.bones.filter((k) => !(layers && region.hidden?.includes(k))).filter((k) => !held_ || k === held_).map((k) => <mesh key={k} geometry={geo(k)} material={mat("bone", k)} userData={{ id: k, pick: look.view === "skeleton" && region.set!.some((b) => b.id === k) ? k : undefined }} />)}
          {look.view === "bone" && region.set!.find((b) => b.id === look.bone)!.parts.filter((p) => look.parts || p.id === look.lit).map(({ id }) => <mesh key={id} geometry={geo(id)} material={mat("place", id)} userData={{ id, pick: look.parts ? id : undefined }} />)}
          {layers && region.under.map((k) => <mesh key={k} geometry={geo(k)} material={made.under.get(k)} userData={{ id: k }} />)}
          {layers && region.whole.map((k) => <mesh key={k} geometry={geo(k)} material={k.startsWith("skin") ? made.mats.skin : k.startsWith("at ") ? made.mats.tendon : made.mats.muscle} raycast={through} />)}
          {layers && colors && region.layers[top].muscle && !done && (() => { const m = region.muscles.find((x) => x.id === region.layers[top].muscle)!; return [...m.origin.map((id) => [id, "origin"] as const), ...m.insertion.map((id) => [id, "insertion"] as const)].map(([id, k]) => <mesh key={`${k} ${id}`} geometry={geo(id)} material={mat(k, id)} raycast={through} />); })()}
          {/* A folded layer is drawn where it went, but a click tests where it was: so it lets clicks through. */}
          {layers && region.layers.map((l, i) => <mesh key={l.id} geometry={geo(l.part)} material={made.layer[i]} ref={(m) => { shapes.current[i] = m; }} userData={{ id: l.id, pick: l.muscle && l.id }} raycast={i < open ? through : THREE.Mesh.prototype.raycast} />)}
          {picked && <mesh geometry={geo(shapeOf(region.layers.find((l) => l.muscle === picked.id)!))} material={look.view === "alone" && look.through ? made.mats.faint : made.mats.muscle} renderOrder={2} userData={{ id: region.layers[alone].id }} />}
          {picked && look.view === "alone" && look.ends && [...picked.origin.map((id) => [id, "origin"] as const), ...picked.insertion.map((id) => [id, "insertion"] as const)].map(([id, k]) => <mesh key={id} geometry={geo(id)} material={mat(k, id)} userData={{ id }} />)}
          {look.view === "places" && region.places.map(({ id }) => <mesh key={id} geometry={geo(id)} material={look.chosen.includes(id) ? mat(look.origin ? "origin" : "insertion", id) : mat("place", id)} userData={{ id, pick: id }} />)}
        {layers && close && !done && (
          <group ref={handle} renderOrder={50} onPointerDown={take} onPointerOver={() => { document.body.style.cursor = "grab"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
            <Peel />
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

/** What Tab stops at on the whole body, one for each region; and, close up, the gold handle. The page says what each does (shell/pick.tsx). */
function Way({ region }: { region: Region }) {
  const at = useRef<THREE.Mesh>(null);
  usePick(`region-${region.id}`, at);
  return <mesh ref={at} position={region.on.at} raycast={() => null}><boxGeometry args={[60, 60, 60]} /><meshBasicMaterial visible={false} /></mesh>;
}
function Peel() {
  const at = useRef<THREE.Mesh>(null);
  usePick("peel", at);
  return <mesh ref={at} raycast={() => null}><sphereGeometry args={[0.012, 12, 8]} /><meshBasicMaterial visible={false} /></mesh>;
}
