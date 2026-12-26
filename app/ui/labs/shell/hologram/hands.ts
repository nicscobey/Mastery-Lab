import * as THREE from "three";
import type { HeldBy } from "./grips";

// What the student's pointer is holding over the hologram, frame by frame.
// Not React state: it changes with every pointer move, and only the drawing
// reads it. A lab names its own pieces ("p", "Na", "electron"): `what`.

export type Piece = { what: string; at: THREE.Vector3 };
export type Held = Piece & {
  /** Which of the hologram's own it is (null: a new one, from its pad). */
  index: number | null;
  /** It has really been dragged, not just pressed. */
  moved: boolean;
};
/** One table per page, so one pair of hands (as with shell/pick.tsx). */
export const hands = {
  held: null as Held | null,
  /** How the hand holds a thing carried from its pad (carried.tsx). */
  grip: null as HeldBy | null,
  /** Over the hologram: let go here and it goes in (or stays in). */
  over: false,
  /** 0 to 1: how much the projector wakes up. */
  live: { current: 0 },
  /** Where the next one added starts from, if it was let go by hand. */
  dropped: null as Piece | null,
  /** Which of the hologram's own goes, if it was pulled out by hand. */
  pulled: null as (Piece & { index: number }) | null,
  /** Let go too soon, or not allowed: it floats back to its pad. */
  returned: null as Piece | null,
  /** The hologram's own piece nearest a point on the page, if one is close (set by the hologram). */
  nearest: null as ((x: number, y: number, reach: number) => (Piece & { index: number }) | null) | null,
};

/** A fresh start (the lab was opened, or begun again). */
export function emptyHands() {
  hands.held = hands.dropped = hands.pulled = hands.returned = null;
  hands.grip = null;
  hands.over = false;
  hands.live.current = 0;
}
