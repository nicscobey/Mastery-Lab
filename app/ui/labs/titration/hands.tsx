"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { IndicatorId } from "@/lib/labs/titration/indicators";
import { indicatorBottleAt } from "./bench-props";
import { SafetyGoggles } from "../equipment/goggles/model";
import { Dropper } from "../equipment/dropper/model";
import { Pipette } from "../equipment/pipette/model";
import { FLASK_NECK_Y, FLASK_POWER } from "../equipment/flask/index";
import { STOPCOCK_PINCH } from "../equipment/burette/index";
import type { FittedGrip } from "../shell/hands/grips";
import type { SwirlMotion } from "./flow";
import { BURETTE, TILE_TOP } from "./geometry";
import { aim, type Pose } from "../shell/hands/hand-pose";
import { Arm, HandModel, NEAR, REST_SIZE, X_AXIS, placeArm, placement, slot } from "../shell/hands/first-person";
import { ACTION_GRIPS, ACTION_TIMES, GRIPS, actionElapsed, smooth, actionShot, actionKeys, carrying, shownAction, type HandAction, type HandActionKind, type Key } from "./hand-actions";
import type { Quality } from "../shell/stage/quality";
import { HANDS_LAYER } from "../shell/stage/layers";
import { CarriedBottle } from "./setup-props";

// Titration's first-person hands (the hands themselves, their sleeves and
// arms are the shell's: shell/hands/first-person.tsx). They ride with the
// camera at the bottom corners, like a first-person game; the left hand
// turns the stopcock, the right swirls the flask and does the bench actions.

/** Render layer for the hands (the main camera enables it). */
export { HANDS_LAYER };

/** A hand at work: wrist offset from a point, and finger and back directions (world). */
type TaskPlacement = { offset: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
/** The right hand on the flask's neck to swirl, and the left on the stopcock: each tool's fitted grip (equipment/flask, equipment/burette). */
const onTool = (g: FittedGrip): TaskPlacement => {
  if (g.place.kind !== "on") throw new Error("not an on-tool grip");
  return { offset: g.place.offset, fingers: g.place.fingers, back: g.place.back };
};
const DEFAULT_GRIP = onTool(FLASK_POWER);
const NECK_Y = TILE_TOP + FLASK_NECK_Y;
const DEFAULT_STOPCOCK = onTool(STOPCOCK_PINCH);
/** The stopcock plug's axis runs along x through this point. */
const STOPCOCK_PIVOT = STOPCOCK_PINCH.place.kind === "on" ? STOPCOCK_PINCH.place.anchor : new THREE.Vector3(0, BURETTE.stopcockY, 0);

/**
 * Test-script hooks, like the camera's __labCam: a live grip placement and
 * pose (to fit the hand to the flask without reloading), and the right hand
 * and swirl motion, read back to measure the fit.
 */
type TuningHooks = {
  __labGrip?: { offset: number[]; fingers: number[]; back: number[] };
  __labGripPose?: Pose;
  __labHands?: { right: THREE.Object3D | null; motion: SwirlMotion };
};

/** Dev tuning: ?grip=… or ?stop=… as ox,oy,oz,fx,fy,fz,bx,by,bz. */
function taskPlacement(param: string, fallback: TaskPlacement): TaskPlacement {
  if (typeof window === "undefined") return fallback;
  const n = new URLSearchParams(window.location.search).get(param)?.split(",").map(Number);
  if (!n || n.length !== 9 || n.some((v) => !Number.isFinite(v))) return fallback;
  return { offset: new THREE.Vector3(n[0], n[1], n[2]), fingers: new THREE.Vector3(n[3], n[4], n[5]), back: new THREE.Vector3(n[6], n[7], n[8]) };
}

type StopcockHand = { hold: number; angle: number; last: number; movedAt: number };

/** The left hand holds the stopcock while it's being turned (and a moment after) or while it's open. */
function advanceStopcockHand(s: StopcockHand, open: number, now: number, dt: number) {
  if (Math.abs(open - s.last) > 1e-4) s.movedAt = now;
  s.last = open;
  const holding = open > 0.02 || now - s.movedAt < 1.2;
  s.hold += ((holding ? 1 : 0) - s.hold) * (1 - Math.exp(-dt * 4.5));
  s.angle += (open * (Math.PI / 2) - s.angle) * (1 - Math.exp(-dt * 10));
}


/** Shows the thing the hand is carrying now (none, without an action). */
function showCarried(carried: Record<HandActionKind, THREE.Group | null>, action: HandAction | null) {
  for (const kind of Object.keys(carried) as HandActionKind[]) {
    const g = carried[kind];
    if (g) g.visible = carrying(action, kind);
  }
}

/**
 * The hands. At the bench, both rest at the bottom corners, following the
 * camera. In the close-up views they drop out of sight, unless an action
 * needs one, from any view: adjusting the stopcock brings the left hand to
 * its paddle (it stays while the stopcock is open, and turns with it), and
 * swirling brings the right hand to the flask neck, moving with the flask.
 */
export function FirstPersonHands({
  gloved,
  motion,
  stopcock,
  resting,
  action: liveAction,
  quality,
}: {
  gloved: boolean;
  /** A bench action the right hand is doing (goggles, indicator, filling, pipetting), if any. */
  action: HandAction | null;
  quality: Quality;
  motion: SwirlMotion;
  stopcock: React.RefObject<number>;
  resting: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const t = useRef(0);
  const drop = useRef(0);
  // Left hand on the stopcock: 0 resting … 1 holding; the handle's eased angle.
  const stop = useMemo<StopcockHand>(() => ({ hold: 0, angle: 0, last: 0, movedAt: -10 }), []);
  const place = useMemo(() => placement(), []);
  const grip = useMemo(() => taskPlacement("grip", DEFAULT_GRIP), []);
  const pinch = useMemo(() => taskPlacement("stop", DEFAULT_STOPCOCK), []);
  // The left model is a mirror image: its back of the hand is −x, not +x.
  const rotations = useMemo(
    () => ({
      right: aim(place.right.fingers, place.right.back),
      left: aim(place.left.fingers, place.left.back.clone().negate()),
      grip: aim(grip.fingers, grip.back),
      pinch: aim(pinch.fingers, pinch.back.clone().negate()),
    }),
    [place, grip, pinch],
  );
  const tmp = useMemo(
    () => ({
      idlePos: new THREE.Vector3(),
      idleQuat: new THREE.Quaternion(),
      taskPos: new THREE.Vector3(),
      taskQuat: new THREE.Quaternion(),
      twist: new THREE.Quaternion(),
      tilt: new THREE.Quaternion(),
      tiltEuler: new THREE.Euler(),
      sway: new THREE.Vector3(),
    }),
    [],
  );
  // The right hand's bench actions: their keyframes and grips (computed once per action).
  const actionCurl = useRef(0);
  // Keyframes per action (the action shown can come from the test hook, so looked up each frame).
  const keyCache = useRef<{ action: HandAction; keys: Key[] } | null>(null);
  const keysOf = (a: HandAction | null) => {
    if (!a) return null;
    if (keyCache.current?.action !== a) keyCache.current = { action: a, keys: actionKeys(a, indicatorBottleAt((a.indicator ?? "phenolphthalein") as IndicatorId)) };
    return keyCache.current.keys;
  };
  // The right hand's finger pose: the grip on what it carries in an action, otherwise the flask grip (swirling).
  const shownKind = useRef<HandActionKind | null>(null);
  const rightTarget = useMemo(() => () => (shownKind.current ? ACTION_GRIPS[shownKind.current].pose : FLASK_POWER.pose), []);
  const grips = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(GRIPS) as HandActionKind[]).map((k) => {
          const hand = aim(GRIPS[k].hand.fingers, GRIPS[k].hand.back);
          return [k, { hand, inverse: hand.clone().invert(), offset: GRIPS[k].offset }];
        }),
      ) as Record<HandActionKind, { hand: THREE.Quaternion; inverse: THREE.Quaternion; offset: THREE.Vector3 }>,
    [],
  );
  // Scene objects moved every frame (filled in by ref callbacks).
  const carried = useMemo<Record<HandActionKind, THREE.Group | null>>(() => ({ goggles: null, indicator: null, naoh: null, hcl: null }), []);
  const pipetteFill = useRef(0);
  const dropperSqueeze = useRef(0);
  const arms = useMemo<Record<"left" | "right", { upper: THREE.Mesh | null; elbow: THREE.Mesh | null }>>(
    () => ({ left: { upper: null, elbow: null }, right: { upper: null, elbow: null } }),
    [],
  );
  const rightCurl = useMemo(() => () => Math.max(motion.grip, actionCurl.current), [motion]);
  useEffect(() => {
    (window as unknown as TuningHooks).__labHands = { right: right.current, motion };
  }, [motion]);
  const leftCurl = useMemo(() => () => stop.hold, [stop]);

  useFrame((_, dt) => {
    t.current += dt;
    const step = Math.min(dt, 0.05);
    // Lowered out of view in the close-up views.
    drop.current += ((resting ? 0 : 1) - drop.current) * (1 - Math.exp(-step * 6));
    const hidden = drop.current > 0.98;
    // A slight idle sway, like breathing, plus the lowering (camera space).
    tmp.sway.set(0, Math.sin(t.current * 1.3) * 0.0012 - drop.current * 0.09, 0).applyQuaternion(camera.quaternion);
    const restScale = NEAR * REST_SIZE;

    // Left: to the stopcock while it's being turned or is open.
    advanceStopcockHand(stop, stopcock.current ?? 0, t.current, step);
    if (left.current) {
      tmp.idlePos.copy(place.left.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.left);
      // The hand turns with the paddle, about the plug's axis (a little less, as a wrist would).
      tmp.twist.setFromAxisAngle(X_AXIS, -stop.angle * 0.8);
      tmp.taskPos.copy(pinch.offset).applyQuaternion(tmp.twist).add(STOPCOCK_PIVOT);
      tmp.taskQuat.copy(tmp.twist).multiply(rotations.pinch);
      const k = smooth(stop.hold);
      left.current.position.lerpVectors(tmp.idlePos, tmp.taskPos, k);
      left.current.quaternion.slerpQuaternions(tmp.idleQuat, tmp.taskQuat, k);
      left.current.scale.setScalar(restScale + (1 - restScale) * k);
      left.current.visible = !hidden || stop.hold > 0.01;
    }

    // Right: to the flask neck while swirling, moving (and tipping) with the flask.
    // A bench action (goggles, indicator, filling, pipetting) takes it over.
    const action = shownAction(liveAction);
    const keys = keysOf(action);
    const acting = action && keys ? actionElapsed(action) : -1;
    shownKind.current = action && acting >= 0 && acting < ACTION_TIMES[action.kind].end ? action.kind : null;
    if (right.current && action && keys && acting >= 0 && acting < ACTION_TIMES[action.kind].end) {
      tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
      const grip = grips[action.kind];
      const wristOf = (key: Key, out: { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number }) => {
        if (key.pose === "idle") {
          out.pos.copy(tmp.idlePos);
          out.quat.copy(tmp.idleQuat);
          out.scale = restScale;
          return;
        }
        const { p, q, space } = key.pose;
        const cam = space === "camera";
        out.scale = cam ? NEAR : 1;
        const propPos = cam ? p.clone().multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position) : p;
        const propQuat = cam ? camera.quaternion.clone().multiply(q) : q;
        // The hand turns with the thing it holds; the wrist is where the grip puts it.
        out.quat.copy(propQuat).multiply(grip.hand);
        out.pos.copy(grip.offset).multiplyScalar(out.scale).applyQuaternion(out.quat).negate().add(propPos);
      };
      let i = 0;
      while (i < keys.length - 2 && acting >= keys[i + 1].t) i += 1;
      const a = keys[i];
      const b = keys[i + 1];
      const k = smooth(Math.max(0, Math.min(1, (acting - a.t) / (b.t - a.t))));
      const pa = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };
      const pb = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };
      wristOf(a, pa);
      wristOf(b, pb);
      right.current.position.lerpVectors(pa.pos, pb.pos, k);
      right.current.quaternion.slerpQuaternions(pa.quat, pb.quat, k);
      right.current.scale.setScalar(pa.scale + (pb.scale - pa.scale) * k);
      right.current.visible = true;
      actionCurl.current = a.curl + (b.curl - a.curl) * k;
      // The pipette fills to the mark in the acid, and runs out into the flask.
      pipetteFill.current = action.kind === "hcl" ? (acting < 2.9 ? smooth(Math.max(0, Math.min(1, (acting - 0.75) / 0.7))) : 1 - smooth(Math.max(0, Math.min(1, (acting - 2.95) / 0.8)))) : 0;
      showCarried(carried, action);
    } else if (right.current) {
      actionCurl.current = 0;
      showCarried(carried, null);
      tmp.idlePos.copy(place.right.wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations.right);
      const live = (window as unknown as TuningHooks).__labGrip;
      const offset = live ? new THREE.Vector3(...live.offset) : grip.offset;
      const gripRotation = live ? aim(new THREE.Vector3(...live.fingers), new THREE.Vector3(...live.back)) : rotations.grip;
      // The flask's tilt as it circles (as Flask sets it), about its base.
      tmp.tilt.setFromEuler(tmp.tiltEuler.set(motion.z * 3, 0, -motion.x * 3));
      tmp.taskPos.set(0, NECK_Y - TILE_TOP, 0).add(offset).applyQuaternion(tmp.tilt).add(new THREE.Vector3(motion.x, TILE_TOP, motion.z));
      tmp.taskQuat.copy(tmp.tilt).multiply(gripRotation);
      const k = smooth(motion.grip);
      right.current.position.lerpVectors(tmp.idlePos, tmp.taskPos, k);
      right.current.quaternion.slerpQuaternions(tmp.idleQuat, tmp.taskQuat, k);
      right.current.scale.setScalar(restScale + (1 - restScale) * k);
      right.current.visible = !hidden || motion.grip > 0.01;
    }

    // Upper arms: from the elbow (the end of the forearm sleeve) back to the
    // shoulder, beside and below the eye, whenever a hand is out at work.
    // In an action's close-up the camera stands off to the side, where the
    // student's own shoulder would be, so the upper arm would fill the shot.
    // Putting on goggles, the elbow comes up close in front of the chest: no upper arm then either.
    const offBody = actionShot(action) !== null || action?.kind === "goggles";
    const squeeze = action && shownKind.current ? ACTION_GRIPS[action.kind].squeeze : undefined;
    dropperSqueeze.current = squeeze ? squeeze(actionCurl.current) : 0;
    placeArm(arms.left, left.current, -1, camera, offBody);
    placeArm(arms.right, right.current, 1, camera, offBody);
  });

  const carry = (kind: HandActionKind) => ({
    ref: slot(carried, kind),
    position: GRIPS[kind].offset,
    quaternion: grips[kind].inverse,
    visible: false,
  });
  return (
    <>
      <group ref={left}>
        <HandModel side="left" gloved={gloved} curl={leftCurl} target={STOPCOCK_PINCH.pose} />
      </group>
      <group ref={right}>
        <HandModel side="right" gloved={gloved} curl={rightCurl} target={rightTarget} />
        {/* What the right hand carries in a bench action. */}
        <group {...carry("goggles")}>
          <SafetyGoggles x={0} z={0} />
        </group>
        <group {...carry("indicator")}>
          <Dropper squeeze={dropperSqueeze} />
        </group>
        <group {...carry("naoh")}>
          <CarriedBottle quality={quality} />
        </group>
        <group {...carry("hcl")}>
          <Pipette fill={pipetteFill} />
        </group>
      </group>
      <Arm slots={arms.left} />
      <Arm slots={arms.right} />
    </>
  );
}
