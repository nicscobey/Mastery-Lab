"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { HandModel, NEAR, noArm, placement, pointArm, restAt } from "./first-person";
import { handInTool, type FittedGrip } from "./grips";
import { RELAXED, aim } from "./hand-pose";
import { holding } from "./holding";
import { smooth } from "./keyframes";
import { reachRound } from "./reach";

// The student's hands for any lab whose things move themselves
// (docs/labs/lab-framework.md §9). Both rest at the bottom corners, riding
// with the camera, and drop out of sight in a close-up. When a thing asks for
// a hand (holding.ts) the right one reaches for it, holds it as it moves, and
// goes back to rest. Put it after the camera (LabStage's `afterCamera`).

/** Seconds to reach a thing, and to come back to rest. */
const REACH_S = 0.42;
const BACK_S = 0.5;
/** It comes down onto a thing from this far above it. */
const LIFT = 0.035;

/** Where a hand is (the wrist), how big it's drawn, how closed it is, and how far it is out at work (0 … 1). */
const wrist = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1, curl: 0, working: 0 });
type Wrist = ReturnType<typeof wrist>;
const sway = new THREE.Vector3();
const spin = new THREE.Quaternion();

export function BenchHands({ gloved = true, plain, resting }: { gloved?: boolean; /** In a dim room (first-person.tsx). */ plain?: boolean; /** They show at rest (the whole bench is in view). */ resting: boolean }) {
  const camera = useThree((s) => s.camera);
  const left = useRef<THREE.Group>(null);
  const right = useRef<THREE.Group>(null);
  const arms = useMemo(() => ({ left: noArm(), right: noArm() }), []);
  const rest = useMemo(() => {
    const at = placement();
    return { at, left: aim(at.left.fingers, at.left.back.clone().negate()), right: aim(at.right.fingers, at.right.back) };
  }, []);
  // `from` is where the hand set off from, as the camera saw it, so it rides along if the camera is moving.
  const now = useRef(wrist());
  const from = useRef(wrist());
  const to = useRef(wrist());
  const going = useRef({ id: null as string | null, k: 1, t: 0, drop: 0 });
  const grip = useRef<FittedGrip | null>(null);
  const curl = useMemo(() => () => now.current.curl, []);
  const pose = useMemo(() => () => grip.current?.pose ?? RELAXED, []);

  useEffect(() => {
    holding.shown = true;
    return () => {
      holding.shown = holding.there = false;
      holding.wanted = holding.holder = null;
    };
  }, []);

  useFrame((_, dt) => {
    const g = going.current;
    const step = Math.min(dt, 0.1);
    g.t += step;
    g.drop += ((resting ? 0 : 1) - g.drop) * (1 - Math.exp(-step * 6));
    sway.set(0, Math.sin(g.t * 1.3) * 0.0012 - g.drop * 0.09, 0).applyQuaternion(camera.quaternion);
    const idle = (side: "left" | "right", out: Wrist) => {
      out.scale = restAt(rest.at[side], camera, out.position);
      out.position.multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position).add(sway);
      out.quaternion.copy(camera.quaternion).multiply(rest[side]);
      out.curl = out.working = 0;
    };
    const put = (side: "left" | "right", hand: THREE.Group | null, at: Wrist) => {
      if (!hand) return;
      hand.position.copy(at.position);
      hand.quaternion.copy(at.quaternion);
      hand.scale.setScalar(at.scale);
      hand.visible = at.working > 0.02 || g.drop < 0.98;
      if (hand.visible) pointArm(arms[side], side, hand, at.working, camera);
    };
    idle("left", to.current);
    put("left", left.current, to.current);

    const want = holding.wanted;
    holding.wanted = null;
    if ((want?.id ?? null) !== g.id) {
      // Off to something else, from wherever it is.
      g.id = want?.id ?? null;
      g.k = 0;
      Object.assign(from.current, { scale: now.current.scale, curl: now.current.curl, working: now.current.working });
      const back = spin.copy(camera.quaternion).invert();
      from.current.position.copy(now.current.position).sub(camera.position).applyQuaternion(back);
      from.current.quaternion.copy(back).multiply(now.current.quaternion);
    }
    g.k = Math.min(1, g.k + step / (want ? REACH_S : BACK_S));
    if (want) {
      const { q, wrist: at } = inTool(want.grip);
      const { thing } = want;
      to.current.scale = thing.scale.x;
      to.current.quaternion.copy(thing.quaternion).multiply(q);
      to.current.position.copy(at).multiplyScalar(to.current.scale).applyQuaternion(thing.quaternion).add(thing.position);
      to.current.curl = want.grip.holdCurl;
      to.current.working = 1;
      reachRound(want.grip, to.current, to.current.scale, 1, camera as THREE.PerspectiveCamera);
      // The fingers have opened from the last thing before they take the next one's shape.
      if (g.k > 0.3 || from.current.curl < 0.02) grip.current = want.grip;
    } else idle("right", to.current);
    if (g.k < 1) {
      const k = smooth(g.k);
      now.current.position.copy(from.current.position).applyQuaternion(camera.quaternion).add(camera.position).lerp(to.current.position, k);
      now.current.position.y += Math.sin(Math.PI * k) * LIFT * (to.current.scale + (from.current.scale - to.current.scale) * (1 - k));
      now.current.quaternion.copy(camera.quaternion).multiply(from.current.quaternion).slerp(to.current.quaternion, k);
      now.current.scale = from.current.scale + (to.current.scale - from.current.scale) * k;
      now.current.working = from.current.working + (to.current.working - from.current.working) * k;
      now.current.curl = g.k < 0.3 ? from.current.curl * (1 - g.k / 0.3) : to.current.curl * THREE.MathUtils.smoothstep(g.k, 0.65, 1);
    } else {
      now.current.position.copy(to.current.position);
      now.current.quaternion.copy(to.current.quaternion);
      Object.assign(now.current, { scale: to.current.scale, curl: to.current.curl, working: to.current.working });
    }
    put("right", right.current, now.current);
    holding.holder = g.id;
    holding.there = want !== null && g.k === 1;
  });

  return (
    <>
      <group ref={left}>
        <HandModel side="left" arm={arms.left} gloved={gloved} plain={plain} />
      </group>
      <group ref={right}>
        <HandModel side="right" arm={arms.right} gloved={gloved} plain={plain} curl={curl} target={pose} />
      </group>
    </>
  );
}

/** Where each grip puts the hand on its thing (worked out once). */
const places = new WeakMap<FittedGrip, ReturnType<typeof handInTool>>();
function inTool(grip: FittedGrip) {
  let at = places.get(grip);
  if (!at) places.set(grip, (at = handInTool(grip)));
  return at;
}
