import * as THREE from "three";
import { aim, type Pose } from "./hand-pose";

// Grips (docs/labs/lab-framework.md §9). A grip family (pinch, power, …) is
// how a hand holds things; each tool declares its own fitted version, keyed
// `tool.family`: the hand's pose, where the hand sits on the tool and which
// way it faces, and (for a pinch that squeezes) a squeeze curve. One generic
// pose per family doesn't fit every tool: the dropper needed its own.
//
// Two placements:
// - "held": the tool moves with the hand (a bottle, the dropper). `offset`
//   is the wrist from the tool's origin in hand space, as each lab's hands component places
//   the hand round what it carries.
// - "on": the hand goes to a tool that stays put (the flask while swirling,
//   the stopcock). `offset` is the wrist from `anchor`, in the tool's space.
//
// Every fitted grip is measured against its tool in
// each lab's hand-fit test (lib/labs/<lab>/test/hand-fit.test.ts).

export type GripFamily = "pinch" | "power" | "tongs" | "plunger" | "twist";
export type Side = "left" | "right";

export type FittedGrip = {
  tool: string;
  family: GripFamily;
  side: Side;
  /** The hand's pose when it holds the tool (hand-pose.ts), reached at `holdCurl`. */
  pose: Pose;
  holdCurl: number;
  /** For a pinch that squeezes: how far the tool gives (0…1) at a curl. */
  squeeze?: (curl: number) => number;
  /**
   * The ways the hand can move on the tool and still fit: turned about
   * `axis` (the tool's space), through its origin or `through`, between `min`
   * and `max` radians (all the way round if they're left out). A round tool
   * turns about its own axis. The hand uses it to bring the arm in from the
   * student's own side (reach.ts). Left out: it only fits one way.
   */
  turn?: { axis: THREE.Vector3; through?: THREE.Vector3; min?: number; max?: number };
  place:
    | { kind: "held"; hand: { fingers: THREE.Vector3; back: THREE.Vector3 }; offset: THREE.Vector3 }
    | { kind: "on"; anchor: THREE.Vector3; offset: THREE.Vector3; fingers: THREE.Vector3; back: THREE.Vector3 };
};

/** A round, upright tool: the hand fits it from any side. */
export const ALL_ROUND = { axis: new THREE.Vector3(0, 1, 0) };

export const gripKey = (g: FittedGrip) => `${g.tool}.${g.family}`;

/**
 * Where the hand is in the tool's space: its rotation, and the wrist. A
 * left hand is a mirror image (its back is −x), as the hands draw it.
 */
export function handInTool(g: FittedGrip): { q: THREE.Quaternion; wrist: THREE.Vector3 } {
  if (g.place.kind === "held") {
    const q = aim(g.place.hand.fingers, g.place.hand.back);
    return { q, wrist: g.place.offset.clone().negate().applyQuaternion(q) };
  }
  const back = g.side === "left" ? g.place.back.clone().negate() : g.place.back;
  return { q: aim(g.place.fingers, back), wrist: g.place.anchor.clone().add(g.place.offset) };
}

/** A held grip as hand-actions.ts and hands.tsx use it (hand directions and wrist offset). */
export function heldGrip(g: FittedGrip): { hand: { fingers: THREE.Vector3; back: THREE.Vector3 }; offset: THREE.Vector3 } {
  if (g.place.kind !== "held") throw new Error(`${gripKey(g)} isn't a held grip.`);
  return { hand: g.place.hand, offset: g.place.offset };
}
