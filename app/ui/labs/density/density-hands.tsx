"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { SafetyGoggles } from "../equipment/goggles/model";
import { MetalSample } from "../equipment/metal-sample/model";
import { WashBottle } from "../equipment/wash-bottle/model";
import { Arm, HandModel, NEAR, REST_SIZE, placeArm, placement, type ArmSlots } from "../shell/hands/first-person";
import { aim } from "../shell/hands/hand-pose";
import { actionElapsed, between, type Key } from "../shell/hands/keyframes";
import type { Quality } from "../shell/stage/quality";
import { ACTION_GRIPS, ACTION_TIMES, CARRIES, GRIPS, actionKeys, shownAction, type Carried, type DensityHandAction } from "./density-actions";
import { EasedBeaker, EasedCylinder, WATER_LABEL } from "./water";

// Density's first-person hands (the hands, sleeves and arms are the shell's:
// shell/hands/first-person.tsx). Both rest at the bottom corners, riding with
// the camera; in a close-up they drop out of sight. The right hand does the
// bench actions (density-actions.ts), carrying a copy of the thing it holds
// while the one on the bench is hidden (density-canvas.tsx).

export type HeldThings = {
  /** The sample in hand (0–2), and its volume, mL (its rod's length). */
  sample: number;
  sampleML: number;
  /** The beaker's water and the cylinder's level now, mL. */
  beakerML: number;
  cylinderML: number;
  /** The sample in the cylinder, if any: it goes with it when it's poured out. */
  sunk: { sample: number; volumeML: number } | null;
};

export function DensityHands({ gloved, resting, action: liveAction, quality, held }: { gloved: boolean; resting: boolean; action: DensityHandAction | null; quality: Quality; held: HeldThings }) {
  const camera = useThree((s) => s.camera);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const t = useRef(0);
  const drop = useRef(0);
  const place = useMemo(() => placement(), []);
  const rotations = useMemo(() => ({ right: aim(place.right.fingers, place.right.back), left: aim(place.left.fingers, place.left.back.clone().negate()) }), [place]);
  const grips = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(GRIPS).map(([k, g]) => {
          const hand = aim(g.hand.fingers, g.hand.back);
          return [k, { hand, inverse: hand.clone().invert(), offset: g.offset }];
        }),
      ) as Record<keyof typeof GRIPS, { hand: THREE.Quaternion; inverse: THREE.Quaternion; offset: THREE.Vector3 }>,
    [],
  );
  const tmp = useMemo(() => ({ idlePos: new THREE.Vector3(), idleQuat: new THREE.Quaternion(), sway: new THREE.Vector3(), pa: wristPose(), pb: wristPose() }), []);
  const keyCache = useRef<{ action: DensityHandAction; keys: Key[] } | null>(null);
  const keysOf = (a: DensityHandAction) => {
    if (keyCache.current?.action !== a) keyCache.current = { action: a, keys: actionKeys(a) };
    return keyCache.current.keys;
  };
  const curl = useRef(0);
  const shownGrip = useRef(ACTION_GRIPS.to_balance);
  const rightCurl = useMemo(() => () => curl.current, []);
  const rightTarget = useMemo(() => () => shownGrip.current.pose, []);
  const leftCurl = useMemo(() => () => 0, []);
  // What the hand carries (one of each, shown only while it's in the hand), and each one's grip offset.
  const gogglesRef = useRef<THREE.Group>(null);
  const sampleRef = useRef<THREE.Group>(null);
  const beakerRef = useRef<THREE.Group>(null);
  const washBottleRef = useRef<THREE.Group>(null);
  const cylinderRef = useRef<THREE.Group>(null);
  const arms = useMemo<Record<"left" | "right", ArmSlots>>(() => ({ left: { upper: null, elbow: null }, right: { upper: null, elbow: null } }), []);

  useFrame((_, dt) => {
    const carried: Record<Carried, THREE.Group | null> = { goggles: gogglesRef.current, sample: sampleRef.current, beaker: beakerRef.current, washBottle: washBottleRef.current, cylinder: cylinderRef.current };
    t.current += dt;
    const step = Math.min(dt, 0.05);
    drop.current += ((resting ? 0 : 1) - drop.current) * (1 - Math.exp(-step * 6));
    const hidden = drop.current > 0.98;
    tmp.sway.set(0, Math.sin(t.current * 1.3) * 0.0012 - drop.current * 0.09, 0).applyQuaternion(camera.quaternion);
    const restScale = NEAR * REST_SIZE;
    const idle = (side: "left" | "right") => {
      tmp.idlePos.copy(place[side].wrist).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(tmp.sway);
      tmp.idleQuat.copy(camera.quaternion).multiply(rotations[side]);
    };
    if (left.current) {
      idle("left");
      left.current.position.copy(tmp.idlePos);
      left.current.quaternion.copy(tmp.idleQuat);
      left.current.scale.setScalar(restScale);
      left.current.visible = !hidden;
    }
    const action = shownAction(liveAction);
    const acting = action ? actionElapsed(action) : -1;
    const busy = action !== null && acting >= 0 && acting < ACTION_TIMES[action.kind].end;
    for (const c of Object.keys(carried) as Carried[]) {
      const g = carried[c];
      if (g) g.visible = busy && action !== null && CARRIES[action.kind] === c && acting >= ACTION_TIMES[action.kind].carry[0] && acting < ACTION_TIMES[action.kind].carry[1];
    }
    if (!right.current) return;
    idle("right");
    if (busy && action) {
      const grip = grips[action.kind];
      shownGrip.current = ACTION_GRIPS[action.kind];
      const { a, b, k } = between(keysOf(action), acting);
      wristAt(a, grip, camera, tmp.idlePos, tmp.idleQuat, restScale, tmp.pa);
      wristAt(b, grip, camera, tmp.idlePos, tmp.idleQuat, restScale, tmp.pb);
      right.current.position.lerpVectors(tmp.pa.pos, tmp.pb.pos, k);
      right.current.quaternion.slerpQuaternions(tmp.pa.quat, tmp.pb.quat, k);
      right.current.scale.setScalar(tmp.pa.scale + (tmp.pb.scale - tmp.pa.scale) * k);
      right.current.visible = true;
      curl.current = a.curl + (b.curl - a.curl) * k;
      // Each carried thing sits in the hand as its grip places it.
      const c = carried[CARRIES[action.kind]];
      if (c) {
        c.position.copy(grip.offset);
        c.quaternion.copy(grip.inverse);
      }
    } else {
      curl.current = 0;
      right.current.position.copy(tmp.idlePos);
      right.current.quaternion.copy(tmp.idleQuat);
      right.current.scale.setScalar(restScale);
      right.current.visible = !hidden;
    }
    // Upper arms whenever a hand is out at work (not putting on goggles: the elbow's in front of the chest).
    const offBody = action?.kind === "goggles";
    placeArm(arms.left, left.current, -1, camera, offBody);
    placeArm(arms.right, right.current, 1, camera, offBody);
  });

  return (
    <>
      <group ref={left}>
        <HandModel side="left" gloved={gloved} curl={leftCurl} target={ACTION_GRIPS.to_balance.pose} />
      </group>
      <group ref={right}>
        <HandModel side="right" gloved={gloved} curl={rightCurl} target={rightTarget} />
        <group ref={gogglesRef} visible={false}>
          <SafetyGoggles x={0} z={0} />
        </group>
        <group ref={sampleRef} visible={false}>
          <MetalSample id="held-sample" volumeML={held.sampleML} upright number={held.sample + 1} />
        </group>
        <group ref={beakerRef} visible={false}>
          <EasedBeaker id="held-beaker" mL={held.beakerML} quality={quality} label={WATER_LABEL} />
        </group>
        <group ref={washBottleRef} visible={false}>
          <WashBottle id="held-wash-bottle" quality={quality} />
        </group>
        <group ref={cylinderRef} visible={false}>
          <EasedCylinder id="held-cylinder" levelML={held.cylinderML} quality={quality}>
            {held.sunk && <MetalSample id="held-sunk" volumeML={held.sunk.volumeML} upright number={held.sunk.sample + 1} />}
          </EasedCylinder>
        </group>
      </group>
      <Arm slots={arms.left} />
      <Arm slots={arms.right} />
    </>
  );
}

const wristPose = () => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 });

/** Where the wrist is at a keyframe: at rest, or holding the thing where the key puts it (the hand turns with it). */
function wristAt(
  key: Key,
  grip: { hand: THREE.Quaternion; offset: THREE.Vector3 },
  camera: THREE.Camera,
  idlePos: THREE.Vector3,
  idleQuat: THREE.Quaternion,
  restScale: number,
  out: ReturnType<typeof wristPose>,
) {
  if (key.pose === "idle") {
    out.pos.copy(idlePos);
    out.quat.copy(idleQuat);
    out.scale = restScale;
    return;
  }
  const { p, q, space } = key.pose;
  const cam = space === "camera";
  out.scale = cam ? NEAR : 1;
  const propPos = cam ? p.clone().multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position) : p;
  const propQuat = cam ? camera.quaternion.clone().multiply(q) : q;
  out.quat.copy(propQuat).multiply(grip.hand);
  out.pos.copy(grip.offset).multiplyScalar(out.scale).applyQuaternion(out.quat).negate().add(propPos);
}
