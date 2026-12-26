import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { follow, letGo } from "./follow";
import { PROJECTOR } from "./places";

// The table turning, and the hologram over it: one turn for both, so what's
// drawn always goes round with the table. Students drag the table's top or
// the space round the hologram, or press Q and E. The table stays where it's
// left; a hologram that was tilted settles back upright. Not React state: it
// changes every frame, and only the drawing reads it. One table per page.

export const turntable = {
  /** Round, and tilted toward or away (radians). */
  yaw: 0,
  tilt: 0,
  /** Still turning after a flick, radians a second. */
  speed: 0,
  holding: false,
  /** Seconds since it was last touched. */
  idle: 0,
  /** Turning back to the front. */
  home: false,
};

/** Turns it back to the front: something new is on it, or the student asked. */
export function faceFront() {
  if (turntable.holding) return;
  turntable.home = true;
  turntable.speed = 0;
}
/** One press of a key: a little way round, -1 or 1. */
export function nudge(way: number, still: boolean) {
  turntable.home = false;
  if (still) turntable.yaw += way * 0.3;
  else turntable.speed = THREE.MathUtils.clamp(turntable.speed + way * 1.1, -4, 4);
}
export function resetTurntable() {
  Object.assign(turntable, { yaw: 0, tilt: 0, speed: 0, holding: false, idle: 0, home: false });
}

/** One frame of it (the table calls this). */
export function runTurntable(dt: number, still: boolean) {
  const s = turntable;
  if (s.holding) {
    s.idle = 0;
    s.home = false;
    return;
  }
  s.idle += dt;
  s.yaw += s.speed * dt;
  s.speed *= Math.exp(-dt * 2.4);
  const back = still ? 1 : 1 - Math.exp(-dt * 2.6);
  if (s.home) {
    // The short way round.
    s.yaw = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw)) * (1 - back);
    if (Math.abs(s.yaw) < 0.002) s.home = false;
  }
  if (s.home || s.idle > 3) s.tilt -= s.tilt * back;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const spun = new THREE.Quaternion();
/** Turns a hologram with the table. `sway`: a slow rock, so its depth shows. */
export function turnWithTable(g: THREE.Object3D, sway = 0) {
  g.quaternion.setFromAxisAngle(X, turntable.tilt).multiply(spun.setFromAxisAngle(Y, turntable.yaw + sway));
}

const flick = (by: number, ms: number) => THREE.MathUtils.clamp(by / Math.max(0.008, ms / 1000), -6, 6);

/** Dragging the table's top: the spot under the pointer stays under it. From near the middle, where a long drag would hardly turn it, it turns as the hologram does. */
export function useTurnTable() {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  useEffect(() => letGo, []);
  return useMemo(() => {
    const ray = new THREE.Raycaster();
    const top = new THREE.Plane(Y, 0);
    const ndc = new THREE.Vector2();
    const p = new THREE.Vector3();
    /** Where the pointer is on the top, from the middle: how far, and which way round. */
    const spot = (e: PointerEvent) => {
      const box = dom.getBoundingClientRect();
      ndc.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(top, p)) return null;
      const z = p.z - PROJECTOR.z;
      return { r: Math.hypot(p.x, z), angle: Math.atan2(p.x, z) };
    };
    return (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const from = spot(e.nativeEvent);
      if (!from || from.r < PROJECTOR.r) return turnByHand(e.nativeEvent);
      let was: number | null = from.angle;
      hold(e.nativeEvent, (m) => {
        const to = spot(m);
        // Too near the middle to say which way round.
        const now = to && to.r > 0.1 ? to.angle : null;
        const by = was === null || now === null ? 0 : Math.atan2(Math.sin(now - was), Math.cos(now - was));
        was = now;
        return by;
      });
    };
  }, [camera, dom]);
}

/** Dragging the hologram itself: across turns it (and the table), up and down tilts it. */
export function turnByHand(e: PointerEvent) {
  let y = e.clientY;
  let x = e.clientX;
  hold(e, (m) => {
    turntable.tilt = THREE.MathUtils.clamp(turntable.tilt + (m.clientY - y) * 0.008, -0.9, 0.9);
    const by = (m.clientX - x) * 0.011;
    x = m.clientX;
    y = m.clientY;
    return by;
  });
}

function hold(e: PointerEvent, move: (e: PointerEvent) => number) {
  const s = turntable;
  let t = performance.now();
  follow(
    e,
    (m) => {
      const at = performance.now();
      const by = move(m);
      s.yaw += by;
      s.speed = flick(by, at - t);
      t = at;
    },
    () => {
      s.holding = false;
      // Held still before letting go: it stays there.
      if (performance.now() - t > 90) s.speed = 0;
    },
  );
  s.holding = true;
  s.speed = 0;
}
