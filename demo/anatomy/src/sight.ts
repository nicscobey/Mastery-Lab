import * as THREE from "three";
import { follow } from "@/app/ui/labs/shell/hologram/follow";

// Where the student looks from, close up. The body lies still: the view goes
// round it and over it, as if walking round the table. The head is always up
// on the screen, and the view never goes under the table. It rests at the best
// angle for the layer (dissect.tsx) until the student moves it. Not React
// state: it changes every frame.

export const sight = {
  /** Round the body's long line, and over it toward the head or the feet (radians, from the resting view). */
  yaw: 0, pitch: 0,
  /** The student has moved it: it stays there until the next layer, or "Best view". */
  free: false,
  holding: false,
  /** How far round this region the view goes. */
  around: 1.2,
};
const TO_HEAD = -0.5, TO_FEET = 0.55;
export function move(yaw: number, pitch: number) {
  sight.free = true;
  sight.yaw = THREE.MathUtils.clamp(sight.yaw + yaw, -sight.around, sight.around);
  sight.pitch = THREE.MathUtils.clamp(sight.pitch + pitch, TO_HEAD, TO_FEET);
}
export const bestView = () => { sight.free = false; };
/** Dragging anything that isn't the gold handle. */
export function lookByHand(e: PointerEvent) {
  let x = e.clientX, y = e.clientY;
  sight.holding = true;
  follow(e, (m) => { move((m.clientX - x) * 0.007, (m.clientY - y) * 0.005); x = m.clientX; y = m.clientY; }, () => { sight.holding = false; });
}
