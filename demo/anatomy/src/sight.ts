import * as THREE from "three";
import { follow, letGo } from "@/app/ui/labs/shell/hologram/follow";
import { grab } from "@/app/ui/labs/shell/stage/grab";

// Where the student looks from, close up. The view turns every way round
// whatever is in the middle of the screen, with no stops: over it, under it,
// behind it. It never moves by itself. Only the student moves it, or a button
// that says so ("Best view", "Flip the body", a region). Zooming is a lens: a
// smaller window on the same picture, so it can't cut into the model.
// Not React state: it changes every frame.

export const sight = {
  /** How the region is turned, as the camera sees it; and what it is easing to. */
  q: new THREE.Quaternion(), to: new THREE.Quaternion(),
  /** The point it turns round, in the region's own meters, and where that is in the room. */
  pivot: new THREE.Vector3(), at: new THREE.Vector3(),
  /** A button asked for the best view: `ask` until the best view has been worked out, `home` on the way there. */
  ask: true, home: false,
  /** A new drag: choose what to turn round. */
  grip: false,
  holding: false,
  /** Which way the camera's right and up are, in the room. */
  right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), out: new THREE.Vector3(0, 0, 1),
};
/** The window on the picture: its middle (-1 to 1) and its size (1 all of it), and what they ease to. */
export const lens = { x: 0, y: 0, size: 1, to: { x: 0, y: 0, size: 1 } };
const CLOSEST = 1 / 22, FURTHEST = 1.5;

const spin = new THREE.Quaternion();
/** Turns the view: across and up (radians), and tipping it to the side. */
export function move(across: number, up: number, tip = 0) {
  sight.home = false; sight.ask = false;
  sight.to.premultiply(spin.setFromAxisAngle(sight.up, across)).premultiply(spin.setFromAxisAngle(sight.right, up));
  if (tip) sight.to.premultiply(spin.setFromAxisAngle(sight.out, tip));
  sight.to.normalize();
}
export const bestView = () => { sight.ask = true; };
/** Closer or further, keeping what's at (x, y) on the screen where it is (-1 to 1). */
export function zoom(by: number, x = 0, y = 0) {
  sight.home = false; sight.ask = false;
  const t = lens.to, size = THREE.MathUtils.clamp(t.size * by, CLOSEST, FURTHEST);
  t.x += x * (t.size - size); t.y += y * (t.size - size); t.size = size; keep();
}
/** Slides the picture, in parts of the screen. */
export function slide(x: number, y: number) { sight.home = false; sight.ask = false; lens.to.x -= x * lens.to.size; lens.to.y -= y * lens.to.size; keep(); }
const keep = () => { lens.to.x = THREE.MathUtils.clamp(lens.to.x, -1, 1); lens.to.y = THREE.MathUtils.clamp(lens.to.y, -1, 1); };
export const wholePicture = () => { Object.assign(lens.to, { x: 0, y: 0, size: 1 }); };

/** The lens, put on the camera: each frame, after easing. */
export function wear(camera: THREE.PerspectiveCamera, w: number, h: number, k: number) {
  for (const a of ["x", "y", "size"] as const) lens[a] += (lens.to[a] - lens[a]) * k;
  if (Math.abs(lens.size - 1) < 1e-4 && Math.abs(lens.x) + Math.abs(lens.y) < 1e-4) { if (camera.view) camera.clearViewOffset(); return; }
  camera.setViewOffset(w, h, (w / 2) * (1 + lens.x - lens.size), (h / 2) * (1 - lens.y - lens.size), w * lens.size, h * lens.size);
}

/** Dragging anything that isn't the gold handle turns the view; with Shift or the right button, it slides. */
export function lookByHand(e: PointerEvent) {
  if (hands.size > 1) return;
  let x = e.clientX, y = e.clientY;
  const slides = e.shiftKey || e.button === 2;
  sight.holding = true; sight.grip = !slides;
  follow(e, (m) => {
    const dx = m.clientX - x, dy = m.clientY - y; x = m.clientX; y = m.clientY;
    // Close in, the same drag turns it less, so a small thing doesn't fly past.
    if (slides) slide((dx * 2) / window.innerWidth, (-dy * 2) / window.innerHeight);
    else { const k = 0.0075 * Math.pow(Math.min(1, lens.size), 0.45); move(dx * k, dy * k); }
  }, () => { sight.holding = false; });
}

const hands = new Map<number, { x: number; y: number }>();
/** The wheel, and two fingers, on the lab's picture. `on`: whether the dissection table has them now. Two fingers zoom, slide and tip. */
export function listen(dom: HTMLElement) {
  const at = (x: number, y: number) => { const r = dom.getBoundingClientRect(); return [((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2] as const; };
  const wheel = (e: WheelEvent) => {
    if (e.target !== dom) return;
    e.preventDefault(); e.stopPropagation();
    zoom(Math.exp(Math.max(-80, Math.min(80, e.deltaY * (e.deltaMode ? 16 : 1))) * (e.ctrlKey ? 0.011 : 0.0032)), ...at(e.clientX, e.clientY));
  };
  const pair = () => { const [a, b] = [...hands.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.hypot(a.x - b.x, a.y - b.y), way: Math.atan2(b.y - a.y, b.x - a.x) }; };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || e.target !== dom) return;
    hands.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (hands.size === 2) { letGo(); grab.on = true; e.stopPropagation(); }
  };
  const moved = (e: PointerEvent) => {
    if (!hands.has(e.pointerId)) return;
    if (hands.size !== 2) { hands.set(e.pointerId, { x: e.clientX, y: e.clientY }); return; }
    const was = pair(); hands.set(e.pointerId, { x: e.clientX, y: e.clientY }); const now = pair();
    slide(((now.x - was.x) * 2) / dom.clientWidth, (-(now.y - was.y) * 2) / dom.clientHeight);
    if (was.far > 10 && now.far > 10) zoom(was.far / now.far, ...at(now.x, now.y));
    const tip = Math.atan2(Math.sin(now.way - was.way), Math.cos(now.way - was.way)); if (Math.abs(tip) < 0.5) move(0, 0, -tip);
  };
  const up = (e: PointerEvent) => { if (hands.delete(e.pointerId) && hands.size < 2) grab.on = false; };
  const menu = (e: Event) => e.preventDefault();
  window.addEventListener("wheel", wheel, { capture: true, passive: false });
  window.addEventListener("pointerdown", down, true); window.addEventListener("pointermove", moved, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
  dom.addEventListener("contextmenu", menu);
  return () => {
    hands.clear();
    window.removeEventListener("wheel", wheel, true);
    window.removeEventListener("pointerdown", down, true); window.removeEventListener("pointermove", moved, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
    dom.removeEventListener("contextmenu", menu);
  };
}

/** For tests: how the view is now. */
if (typeof window !== "undefined") (window as unknown as { __labView: unknown }).__labView = { sight, lens };
