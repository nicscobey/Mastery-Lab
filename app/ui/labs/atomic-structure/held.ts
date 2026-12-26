import * as THREE from "three";
import type { Particle } from "@/lib/labs/atomic-structure/atoms";

// What the student's pointer is doing over the hologram, frame by frame:
// holding a particle, or turning the atom. Not React state: it changes with
// every pointer move, and only the drawing reads it.

export type Held = {
  what: Particle;
  /** Which of the atom's own it is (null: a new one, from its pad). */
  index: number | null;
  /** Where it is, in the room. */
  at: THREE.Vector3;
  /** It has really been dragged, not just pressed. */
  moved: boolean;
};
/** One lab per page, so one pair of hands (as with shell/pick.tsx). */
export const hands = {
  held: null as Held | null,
  /** Over the atom: let go here and it goes in (or stays in). */
  over: false,
  /** 0 to 1: how much the projector wakes up. */
  live: { current: 0 },
  /** Where the next one added starts from, if it was let go by hand. */
  dropped: null as { what: Particle; at: THREE.Vector3 } | null,
  /** Which of the atom's own goes, if it was pulled out by hand. */
  pulled: null as { what: Particle; index: number; at: THREE.Vector3 } | null,
  /** Let go too soon, or not allowed: it floats back to its pad. */
  returned: null as { what: Particle; at: THREE.Vector3 } | null,
  spin: { yaw: 0, pitch: 0, vYaw: 0, holding: false, idle: 0 },
  /** The atom's own particle nearest a point on the page, if one is close (set by the atom). */
  nearest: null as ((x: number, y: number, reach: number) => { what: Particle; index: number; at: THREE.Vector3 } | null) | null,
};

/** A fresh start (the lab was opened, or begun again). */
export function emptyHands() {
  hands.held = hands.dropped = hands.pulled = hands.returned = null;
  hands.over = false;
  hands.live.current = 0;
  Object.assign(hands.spin, { yaw: 0, pitch: 0, vYaw: 0, holding: false, idle: 0 });
}
