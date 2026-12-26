import type * as THREE from "three";
import type { FittedGrip } from "./grips";

// How a thing on the bench asks for the student's hand (bench-hands.tsx
// draws it). A thing that's about to move calls `hold` every frame until it's
// back where it stays, and starts moving only once the hand is there. When it
// stops asking, the hand goes back to rest. Not React state: it changes frame
// by frame, and only the drawing reads it.

type Thing = Pick<THREE.Object3D, "position" | "quaternion" | "scale">;
export type Hold = { id: string; grip: FittedGrip; thing: Thing };

/** One student per page, so one working hand (as with shell/pick.tsx). */
export const holding = {
  /** Hands are drawn in this lab. Without them, nothing waits. */
  shown: false,
  /** Asked for in this frame. */
  wanted: null as Hold | null,
  /** What had the hand in the last frame: nothing else gets it until it's let go. */
  holder: null as string | null,
  /** The hand has reached what it was asked to hold. */
  there: false,
};

/** Asks for the right hand on `thing` (placed in the room itself, not inside a moved group), this frame. True once the hand has hold of it. */
export function hold(id: string, grip: FittedGrip, thing: Thing): boolean {
  if (!holding.shown) return true;
  if (holding.wanted || (holding.holder !== null && holding.holder !== id)) return false;
  holding.wanted = { id, grip, thing };
  return holding.holder === id && holding.there;
}
