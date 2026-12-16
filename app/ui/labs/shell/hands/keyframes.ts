import * as THREE from "three";

// A hand action as keyframes, for every lab: where the thing in the hand
// is at each moment (its base, and which way is up), not the wrist. The hand
// holds it with a fixed grip, so the wrist follows; that keeps a bottle
// upright, or tips it about its mouth, however the hand has to turn.

/** Where the carried thing is: world space, or camera space (drawn close and scaled down, like the resting hands). */
export type PropPose = { p: THREE.Vector3; q: THREE.Quaternion; space: "world" | "camera" };
/** A moment of an action: when (seconds at full length), where the thing is ("idle": the hand at rest), how closed the hand is. */
export type Key = { t: number; pose: PropPose | "idle"; curl: number };

/** Ease in and out (0…1), as the hands move between keyframes. */
export const smooth = (k: number) => k * k * (3 - 2 * k);

/** Seconds into an action, at full length (a faster repeat gets through them sooner; shell/use-actions.ts). */
export const actionElapsed = (a: { startedAt: number; speed?: number }, now = performance.now()) => ((now - a.startedAt) / 1000) * (a.speed ?? 1);

export const Q = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const UPRIGHT = Q();
export const world = (p: THREE.Vector3, q = UPRIGHT): PropPose => ({ p, q, space: "world" });
export const up = (p: THREE.Vector3, dy: number) => p.clone().add(new THREE.Vector3(0, dy, 0));

/** The two keyframes either side of `t`, and how far between them (eased). */
export function between(keys: Key[], t: number): { a: Key; b: Key; k: number } {
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i += 1;
  const a = keys[i];
  const b = keys[i + 1];
  return { a, b, k: smooth(Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)))) };
}
