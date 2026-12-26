"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { BenchHands } from "../hands/bench-hands";
import { hold } from "../hands/holding";
import { ballGrip } from "./grips";
import { hands } from "./hands";

/**
 * The student's hands at the hologram table, the same in every lab: whatever
 * is being dragged is in the right hand. Goes after the camera (LabStage's
 * `afterCamera`). A thing from a pad says how it's held (Carried's `grip`);
 * a piece of the hologram itself is a ball, `piece` the size of `piece`.
 */
export function HologramHands({ resting, piece = 0.022, loose = false }: { resting: boolean; /** A piece's radius. */ piece?: number; /** Pieces come from the pads as they are, drawn by the hologram, not by Carried. */ loose?: boolean }) {
  const thing = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const { held } = hands;
    if (!held?.moved) return;
    const carried = held.index === null ? hands.grip : null;
    // Something that can't be taken now: there's nothing in the hand.
    if (held.index === null && !carried && !loose) return;
    const grip = carried?.grip ?? ballGrip(piece);
    thing.position.copy(held.at);
    if (carried) thing.position.add(carried.at);
    // One id for each way of holding, so a hand still opening from the last thing closes afresh on the next.
    hold(`held ${grip.tool}`, grip, thing);
  });
  return <BenchHands plain resting={resting} />;
}
