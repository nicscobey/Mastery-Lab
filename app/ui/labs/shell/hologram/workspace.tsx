"use client";

import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { grab } from "../stage/grab";
import { follow } from "./follow";
import { emptyHands, hands } from "./hands";
import { padTop } from "./pad";
import { PROJECTOR } from "./places";
import { turnByHand } from "./turntable";

// Working on a hologram by hand, the same in every lab: drag a piece from
// its pad into the light, drag one out to take it away, drag the space
// around it to turn it. The lab says what its pieces are and what putting
// one in means; this does the holding.

/** How far the pointer moves (px) before a press is a drag. */
const DRAG = 7;

export type Workspace = {
  /** The middle of the hologram, in the room. */
  at: THREE.Vector3;
  /** Let go of a piece this near it and it goes in. */
  reach: number;
  /** The hologram can be turned, but nothing taken out. */
  locked?: boolean;
  /** One piece in or out; says whether it happened. */
  change: (what: string, by: 1 | -1) => boolean;
};

export function useWorkspace(space: Workspace) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const latest = useRef(space);
  useEffect(() => {
    latest.current = space;
  });
  useEffect(() => emptyHands, []);
  return useMemo(() => {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane();
    const facing = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    const carry = (e: PointerEvent, what: string, index: number | null, from: THREE.Vector3) => {
      const touch = e.pointerType !== "mouse";
      const held = { what, index, at: from.clone(), moved: false };
      follow(
        e,
        (m, far) => {
          if (!held.moved && far < DRAG) return;
          held.moved = true;
          document.body.style.cursor = "grabbing";
          const { at, reach } = latest.current;
          const box = dom.getBoundingClientRect();
          // Under a finger it couldn't be seen, so it rides a little above.
          ndc.set(((m.clientX - box.left) / box.width) * 2 - 1, 1 - ((m.clientY - (touch ? 34 : 0) - box.top) / box.height) * 2);
          ray.setFromCamera(ndc, camera);
          plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(facing).negate(), at);
          ray.ray.intersectPlane(plane, held.at);
          held.at.y = Math.max(0.02, held.at.y);
          hands.over = held.at.distanceTo(at) < reach;
        },
        (done) => {
          const { over } = hands;
          hands.held = null;
          hands.over = false;
          if (!held.moved) return;
          const at = held.at.clone();
          if (index === null) {
            hands.dropped = { what, at };
            if (!done || !over || !latest.current.change(what, 1)) {
              hands.dropped = null;
              hands.returned = { what, at };
            }
          } else if (done && !over) {
            hands.pulled = { what, index, at };
            if (!latest.current.change(what, -1)) hands.pulled = null;
          }
        },
      );
      hands.held = held;
      hands.grip = null;
    };
    const near = (e: PointerEvent) => (e.pointerType === "mouse" ? 15 : 26);
    return {
      /** For a pad (pad.tsx: onHold). */
      pad: (e: ThreeEvent<PointerEvent>, what: string, at: THREE.Vector3) => {
        if (e.button === 0) carry(e.nativeEvent, what, null, padTop(at));
      },
      /** For the space the hologram is in. */
      space: {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const n = e.nativeEvent;
          const hit = latest.current.locked ? null : hands.nearest?.(n.clientX, n.clientY, near(n));
          if (hit) carry(n, hit.what, hit.index, hit.at);
          else turnByHand(n);
        },
        onPointerOver: hover,
        onPointerMove: hover,
        onPointerOut: () => {
          if (!grab.on) document.body.style.cursor = "";
        },
        onClick: (e: ThreeEvent<MouseEvent>) => e.stopPropagation(),
      },
    };
  }, [camera, dom]);
}
function hover(e: ThreeEvent<PointerEvent>) {
  e.stopPropagation();
  if (!grab.on) document.body.style.cursor = "grab";
}

/** The space the hologram is in, inside HologramTable: a press here takes hold of a piece, or of the whole hologram. `behind`: parts of the hologram are clicked themselves (shell/pick.tsx), so they come first. */
export function HologramSpace({ at, reach, work, behind = false }: { at: THREE.Vector3; reach: number; work: ReturnType<typeof useWorkspace>; behind?: boolean }) {
  return (
    <mesh position={[at.x, at.y, at.z - PROJECTOR.z]} {...work.space}>
      <sphereGeometry args={[reach - 0.02, 20, 14]} />
      <meshBasicMaterial visible={false} side={behind ? THREE.BackSide : THREE.FrontSide} />
    </mesh>
  );
}
