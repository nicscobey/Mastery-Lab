"use client";

import { useFrame, useThree } from "@react-three/fiber";
import type { DepthOfFieldEffect } from "postprocessing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { grab } from "./stage/grab";
import { overlayRects, pagePoint } from "./stage/screen";

// The camera, the same in every lab (docs/labs/unified-lab-ux.md): it eases
// to where the lab wants it (a view, or a shot that frames a hand action),
// lets the student look around (drag to turn, scroll to step in or out,
// within the view's limits), keeps the task's object out from behind the
// overlays, and eases the depth of field with it. The lab supplies only the
// goal for each frame and each view's limits.

/** Where the student is looking from: yaw/pitch (radians) and zoom around the current view. */
export type Orbit = { yaw: number; pitch: number; zoom: number };

/** How far a view lets the student turn, tilt and step in or out. */
export type OrbitLimits = { yaw: number; pitchMin: number; pitchMax: number; zoomMin: number; zoomMax: number };

/** Where the camera should be this frame, and how many meters around its target stay sharp. */
export type CameraGoal = { pos: THREE.Vector3; target: THREE.Vector3; focusRange: number };

export function clampOrbit(l: OrbitLimits, o: Orbit): Orbit {
  return {
    yaw: Math.max(-l.yaw, Math.min(l.yaw, o.yaw)),
    pitch: Math.max(l.pitchMin, Math.min(l.pitchMax, o.pitch)),
    zoom: Math.max(l.zoomMin, Math.min(l.zoomMax, o.zoom)),
  };
}

function setOrbit(ref: React.RefObject<Orbit>, value: Orbit) {
  Object.assign(ref.current, value);
}

function easeFocusRange(effect: DepthOfFieldEffect, goal: number, k: number) {
  effect.cocMaterial.focusRange += (goal - effect.cocMaterial.focusRange) * k;
}

export function CameraRig({
  view,
  limits,
  goal,
  start,
  focus,
  dof,
  orbit,
  keepClear,
}: {
  /** The current view's name: a new view starts looking straight at its subject. */
  view: string;
  /** The current view's look-around limits. */
  limits: OrbitLimits;
  /** Where the camera should be now (called every frame). */
  goal: () => CameraGoal;
  /** Where the camera starts. */
  start: { pos: THREE.Vector3; target: THREE.Vector3 };
  focus: THREE.Vector3;
  dof: React.RefObject<DepthOfFieldEffect | null>;
  orbit: React.RefObject<Orbit>;
  /** The task's object, kept out from behind the overlays. */
  keepClear: THREE.Vector3 | null;
}) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const target = useRef(start.target.clone());
  // The camera before any shift to clear the dialogue panel, and that shift.
  const base = useRef(start.pos.clone());
  const pan = useRef(new THREE.Vector3());
  const clear = useMemo<Clear>(() => ({ goal: new THREE.Vector3(), probe: new THREE.PerspectiveCamera(), p: new THREE.Vector3(), v: new THREE.Vector3(), rects: [], frame: 0 }), []);
  const eased = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const tmp = useMemo(() => ({ offset: new THREE.Vector3(), pos: new THREE.Vector3(), right: new THREE.Vector3() }), []);
  const limitsRef = useRef(limits);
  const goalRef = useRef(goal);
  useEffect(() => {
    limitsRef.current = limits;
    goalRef.current = goal;
  });

  // A new view starts looking straight at its subject.
  useEffect(() => {
    limitsRef.current = limits;
    setOrbit(orbit, { yaw: 0, pitch: 0, zoom: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the view changes
  }, [view, orbit]);

  // Drag to look around, scroll to step in or out.
  useEffect(() => {
    let dragging: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - dragging.x;
      const dy = e.clientY - dragging.y;
      dragging = { x: e.clientX, y: e.clientY };
      if (grab.on) return;
      const o = orbit.current;
      setOrbit(orbit, clampOrbit(limitsRef.current, { yaw: o.yaw - dx * 0.005, pitch: o.pitch + dy * 0.004, zoom: o.zoom }));
    };
    const up = () => {
      dragging = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbit.current;
      setOrbit(orbit, clampOrbit(limitsRef.current, { ...o, zoom: o.zoom * Math.exp(e.deltaY * 0.0012) }));
    };
    dom.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    // The browser took the finger over (a call, a system gesture): the drag is over.
    window.addEventListener("pointercancel", up);
    dom.addEventListener("wheel", wheel, { passive: false });
    return () => {
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      dom.removeEventListener("wheel", wheel);
    };
  }, [dom, orbit]);

  useFrame((_, dt) => {
    // Screenshot hook: a fixed camera set from the test scripts.
    const fixed = (window as unknown as { __labCam?: { pos: number[]; target: number[] } }).__labCam;
    const wanted = goalRef.current();
    const g = fixed ? { pos: new THREE.Vector3(...fixed.pos), target: new THREE.Vector3(...fixed.target) } : wanted;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.2);
    const ko = 1 - Math.exp(-Math.min(dt, 0.1) * 9);
    const o = orbit.current;
    const e = eased.current;
    e.yaw += (o.yaw - e.yaw) * ko;
    e.pitch += (o.pitch - e.pitch) * ko;
    e.zoom += (o.zoom - e.zoom) * ko;
    // Turn the base camera position around the subject: yaw about the
    // vertical, pitch about the camera's horizontal axis, then zoom.
    const { offset, pos, right } = tmp;
    offset.copy(g.pos).sub(g.target);
    offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, e.yaw);
    right.set(offset.z, 0, -offset.x).normalize();
    if (right.lengthSq() > 0) offset.applyAxisAngle(right, -e.pitch);
    offset.multiplyScalar(e.zoom);
    pos.copy(g.target).add(offset);
    base.current.lerp(pos, k);
    target.current.lerp(g.target, k);
    // Worked out from the unshifted camera, so the shift can't feed back on itself.
    panClear(camera as THREE.PerspectiveCamera, base.current, target.current, keepClear, dom, clear);
    pan.current.lerp(clear.goal, k);
    camera.position.copy(base.current).add(pan.current);
    camera.lookAt(pos.copy(target.current).add(pan.current));
    focus.copy(target.current);
    if (dof.current) easeFocusRange(dof.current, wanted.focusRange * e.zoom, k);
  });
  return null;
}

/** Clear space round the target, beyond an overlay's edge (px). */
const CLEAR_MARGIN = 90;

type Clear = { goal: THREE.Vector3; probe: THREE.PerspectiveCamera; p: THREE.Vector3; v: THREE.Vector3; rects: DOMRect[]; frame: number };

const inside = (x: number, y: number, r: DOMRect) =>
  x > r.left - CLEAR_MARGIN && x < r.right + CLEAR_MARGIN && y > r.top - CLEAR_MARGIN && y < r.bottom + CLEAR_MARGIN;

/**
 * Sets `c.goal` to the camera shift (world space) that brings `at` out from
 * behind the overlays: the shortest move (right, left, up or down) past the
 * edge of the one it's behind that lands it clear of all of them and still
 * on screen. Zero when it's already clear. Measures the overlays every few
 * frames (they change size only when their text does).
 */
function panClear(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, target: THREE.Vector3, at: THREE.Vector3 | null, dom: HTMLCanvasElement, c: Clear) {
  c.goal.set(0, 0, 0);
  if (!at) return;
  if (c.frame++ % 6 === 0) c.rects = overlayRects(dom);
  if (!c.rects.length) return;
  const canvas = dom.getBoundingClientRect();
  const probe = c.probe;
  probe.copy(camera);
  probe.position.copy(pos);
  probe.lookAt(target);
  probe.updateMatrixWorld();
  const depth = c.v.copy(at).sub(pos).dot(probe.getWorldDirection(c.p));
  if (depth <= 0) return;
  const p = pagePoint(probe, at, canvas, c.p);
  if (!p) return;
  const behind = c.rects.find((r) => inside(p.x, p.y, r));
  if (!behind) return;
  const moves = [
    { dx: behind.right + CLEAR_MARGIN - p.x, dy: 0 },
    { dx: behind.left - CLEAR_MARGIN - p.x, dy: 0 },
    { dx: 0, dy: behind.top - CLEAR_MARGIN - p.y },
    { dx: 0, dy: behind.bottom + CLEAR_MARGIN - p.y },
  ].sort((a, b) => Math.abs(a.dx) + Math.abs(a.dy) - Math.abs(b.dx) - Math.abs(b.dy));
  const onScreen = (x: number, y: number) => x > canvas.left + 40 && x < canvas.right - 40 && y > canvas.top + 40 && y < canvas.bottom - 40;
  const move = moves.find((m) => onScreen(p.x + m.dx, p.y + m.dy) && !c.rects.some((r) => inside(p.x + m.dx + Math.sign(m.dx), p.y + m.dy + Math.sign(m.dy), r)));
  if (!move) return;
  // Pixels to meters at the target's depth; at most half the view's width.
  const perPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(probe.fov / 2))) / canvas.height;
  const limit = (canvas.width / 2) * perPx;
  const clamp = (v: number) => Math.max(-limit, Math.min(limit, v * perPx));
  // The camera moves the other way: left to move the target right on screen; up to move it down.
  c.goal.setFromMatrixColumn(probe.matrixWorld, 0).multiplyScalar(-clamp(move.dx));
  c.goal.add(c.v.setFromMatrixColumn(probe.matrixWorld, 1).multiplyScalar(clamp(move.dy)));
}
