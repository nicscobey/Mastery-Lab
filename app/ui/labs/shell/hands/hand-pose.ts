import * as THREE from "three";

// The hand models' finger poses, and posing a model by bending its joints.
// No React here, so the unit tests can pose the real model and measure it
// (lib/labs/titration/test/dropper-grip.test.ts).
//
// The models' joints are all direct children of the armature, in hand space
// (as WebXR hand tracking drives them). Bending a joint rotates it, and
// every joint beyond it, about the joint's own x axis.

export const FINGERS = {
  thumb: ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"],
  index: ["index-finger-metacarpal", "index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-phalanx-distal", "index-finger-tip"],
  middle: ["middle-finger-metacarpal", "middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-phalanx-distal", "middle-finger-tip"],
  ring: ["ring-finger-metacarpal", "ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-phalanx-distal", "ring-finger-tip"],
  pinky: ["pinky-finger-metacarpal", "pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-phalanx-distal", "pinky-finger-tip"],
} as const;
export type Finger = keyof typeof FINGERS;

/**
 * Bend (radians, + = toward the palm) at each joint of each finger, from the
 * base; `thumbSwing` also turns the whole thumb at its base (a rotation
 * vector in hand space: axis × angle), to bring it across to face the fingers.
 */
export type Pose = Record<Finger, number[]> & { thumbSwing?: [number, number, number] };
export const RELAXED: Pose = {
  thumb: [0.1, 0.2, 0.25],
  index: [0, 0.32, 0.42, 0.25],
  middle: [0, 0.4, 0.5, 0.3],
  ring: [0, 0.48, 0.55, 0.32],
  pinky: [0, 0.56, 0.6, 0.34],
};

/**
 * Holding the flask by the neck, as people do: the middle of the index and
 * middle fingers round the neck (34 mm across: a loose curl, not a fist; the
 * palm and the web of the thumb stand off the glass), ring and little
 * fingers resting on the cone below it, the thumb swung across to the near
 * side (toward the student), pointing across the front of the flask (toward the fingers) close to
 * the glass with gentle bends (fitted so it follows the glass, not sticking
 * out from it). Fitted with the hand placement (DEFAULT_GRIP)
 * so no part of the glove passes through the glass or over the mouth, where
 * the titrant falls.
 */
export const GRIP: Pose = {
  // Fitted by measuring the glove against the glass (nothing more than about
  // half a millimeter inside it, every finger touching): the hand sits well
  // back, so the neck rests against the middle of the fingers, not in the
  // web of the thumb, and the thumb lies along the near side almost straight
  // (no joint bent much, none bent backward), each finger in a natural curl.
  thumb: [0.42, 0.32, 0.34],
  thumbSwing: [1.75, 1.279, -0.5],
  index: [0, 0.84, 0.927, 0.529],
  middle: [0, 0.812, 0.88, 0.48],
  ring: [0, 0.663, 0.73, 0.401],
  pinky: [0, 0.43, 0.47, 0.289],
};

/**
 * Picking up the goggles by the right arm: the flask grip's thumb, index
 * and middle finger, with the ring and little fingers held straighter, so
 * they stay above the bench as the hand reaches down to the goggles lying
 * there (lib/labs/titration/test/hand-fit.test.ts, every moment).
 */
export const GOGGLES_HOLD: Pose = { ...GRIP, thumb: [0.42, 0.32, 0.5], middle: [0, 0.7, 0.75, 0.25], ring: [0, 0.3, 0.35, 0.2], pinky: [0, 0.1, 0.15, 0.1] };

/**
 * Holding a reagent bottle (84 mm across) round its body: the fingers wrap
 * the far side, the thumb the near side, the palm a little off the glass.
 * Fitted with REAGENT_BOTTLE_POWER (equipment/reagent-bottle) by measuring
 * the glove against the bottle: nothing more than 0.3 mm inside it, every
 * finger touching (lib/labs/titration/test/hand-fit.test.ts).
 */
export const BOTTLE: Pose = {
  thumb: [0.01, 0.32, 0.34],
  thumbSwing: [2.847, 0.918, -0.314],
  index: [0, 0.71, 0.92, 0.5],
  middle: [0, 0.792, 0.823, 0.481],
  ring: [0, 0.532, 0.747, 0.476],
  pinky: [0, 0.068, 0.47, 0.26],
};

/** The pose that is `fitted` when the hand is closed to `curl` (poses are reached from RELAXED). */
const heldAt = (curl: number, fitted: Pose): Pose => {
  const out = (base: number[], fit: number[]) => fit.map((v, i) => base[i] + (v - base[i]) / curl);
  return {
    thumb: out(RELAXED.thumb, fitted.thumb),
    index: out([...RELAXED.index], fitted.index),
    middle: out([...RELAXED.middle], fitted.middle),
    ring: out([...RELAXED.ring], fitted.ring),
    pinky: out([...RELAXED.pinky], fitted.pinky),
    thumbSwing: fitted.thumbSwing!.map((v) => v / curl) as [number, number, number],
  };
};
/** A finger closed on something thin: bent at the knuckle and middle joint, the last joint following. */
const closed = (knuckle: number, middle: number) => [0, knuckle, middle, middle * 0.6];

/**
 * Three upright things held the same way, the four fingers closed round the
 * far side with their pads on it and the thumb closed on the near side: the
 * pipette (7 mm across where it's held), a metal rod (18 mm) and the
 * graduated cylinder (30 mm). Each fitted by measuring the glove against it:
 * every pad touching, nothing more than 0.3 mm in, the thumb clear of the
 * fingers (lib/labs/titration/test/hand-fit.test.ts).
 */
export const PIPETTE_HOLD = heldAt(0.8, {
  thumb: [0.664, 0.375, 0.705],
  thumbSwing: [0.699, 1.356, -0.439],
  index: closed(0.787, 1.121),
  middle: closed(0.805, 1.153),
  ring: closed(0.693, 1.016),
  pinky: closed(0.632, 1.255),
});
export const ROD_HOLD = heldAt(0.8, {
  thumb: [0.794, 0.877, 0.876],
  thumbSwing: [0.962, 2.402, -1.863],
  index: closed(1.074, 1.266),
  middle: closed(1.083, 1.245),
  ring: closed(1.011, 1.185),
  pinky: closed(0.769, 1.04),
});
export const CYLINDER_HOLD = heldAt(0.9, {
  thumb: [0.171, 0.87, 0.802],
  thumbSwing: [1.063, 3.064, -0.746],
  index: closed(0.942, 1.245),
  middle: closed(0.957, 1.235),
  ring: closed(0.804, 1.177),
  pinky: closed(0.425, 1.076),
});

/**
 * Thumb and index pinching the stopcock paddle, the other fingers tucked.
 * Fitted with STOPCOCK_PINCH (equipment/burette) against the stopcock's
 * real shape: the thumb's pad and the side of the index finger on the
 * paddle, neither more than 0.3 mm in.
 */
export const PINCH: Pose = {
  thumb: [0.45, 0.346, 0.286],
  index: [0, 0.7, 0.8, 0.4],
  middle: [0, 1, 1.1, 0.6],
  ring: [0, 1.15, 1.1, 0.6],
  pinky: [0, 1.25, 1.1, 0.55],
};

/**
 * Holding the indicator dropper: the bulb pinched between the pads of the
 * thumb and index finger, from opposite sides, the other fingers curled
 * behind the index. At curl 0.8 (holding) the
 * pads rest on the rubber; at 1 (a squeeze) they press 1.3–1.6 mm in and the
 * bulb squashes to match (squeezeOf). Fitted with DROPPER_PINCH
 * (equipment/dropper) by measuring the glove against the dropper and the bench
 * (hands/fit.ts); lib/labs/titration/test/dropper-grip.test.ts checks it.
 */
export const DROPPER: Pose = {
  thumb: [0.72, 0.461, 0.59],
  thumbSwing: [1.052, 0.94, -0.247],
  index: [0, 0.469, 1.286, 0.908],
  middle: [0, 0.642, 1.08, 0.54],
  ring: [0, 0.802, 1.062, 0.637],
  pinky: [0, 0.899, 0.939, 0.563],
};
/** The line between the pads (dropper space: from x toward z; front to back, with the hand coming in from the right): the bulb squashes along it. */
export const DROPPER_PINCH_YAW = -1.51;
/** How far the bulb is squashed (0…1) at a curl: from the hold (0.8) to a full squeeze (1). */
export const squeezeOf = (curl: number) => Math.max(0, Math.min(1, (curl - 0.7) / 0.3));

export const lerpPose = (a: Pose, b: Pose, k: number): Pose => {
  const out = Object.fromEntries((Object.keys(FINGERS) as Finger[]).map((f) => [f, a[f].map((v, i) => v + ((b[f][i] ?? 0) - v) * k)])) as Pose;
  const sa = a.thumbSwing ?? [0, 0, 0];
  const sb = b.thumbSwing ?? [0, 0, 0];
  out.thumbSwing = [0, 1, 2].map((i) => sa[i] + (sb[i] - sa[i]) * k) as [number, number, number];
  return out;
};

/** Sign that makes "+" bend toward the palm in these models. */
const FLEX_SIGN = -1;

export function poseHand(root: THREE.Object3D, pose: Pose) {
  const bones = new Map<string, THREE.Object3D>();
  root.traverse((o) => bones.set(o.name, o));
  // Always pose from the model's rest pose (stored the first time).
  const rest = (root.userData.rest ??= Object.fromEntries(
    [...bones].map(([name, b]) => [name, { p: b.position.clone(), q: b.quaternion.clone() }]),
  )) as Record<string, { p: THREE.Vector3; q: THREE.Quaternion }>;
  bones.forEach((b, name) => {
    const r = rest[name];
    if (r) {
      b.position.copy(r.p);
      b.quaternion.copy(r.q);
    }
  });
  const axis = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  /** Turns a chain from joint i on: about `local` (the joint's own axis), or `space` (hand space). */
  const turnChain = (chain: THREE.Object3D[], i: number, local: THREE.Vector3, angle: number, space = false) => {
    const joint = chain[i];
    axis.copy(local);
    if (!space) axis.applyQuaternion(joint.quaternion);
    axis.normalize();
    turn.setFromAxisAngle(axis, angle);
    const pivot = joint.position.clone();
    for (let m = i; m < chain.length; m += 1) {
      const b = chain[m];
      if (m > i) b.position.sub(pivot).applyQuaternion(turn).add(pivot);
      b.quaternion.premultiply(turn);
    }
  };
  for (const finger of Object.keys(FINGERS) as Finger[]) {
    const chain = FINGERS[finger].map((n) => bones.get(n)).filter((b): b is THREE.Object3D => !!b);
    if (finger === "thumb" && pose.thumbSwing && chain.length) {
      const r = new THREE.Vector3(...pose.thumbSwing);
      if (r.lengthSq() > 1e-8) turnChain(chain, 0, r, r.length(), true);
    }
    pose[finger].forEach((angle, i) => {
      if (angle && i < chain.length - 1) turnChain(chain, i, new THREE.Vector3(1, 0, 0), FLEX_SIGN * angle);
    });
  }
}

/** Rotation taking the model's finger direction (−y) to `fingers` and the back of the hand (+x) to `back`. */
export function aim(fingers: THREE.Vector3, back: THREE.Vector3): THREE.Quaternion {
  const y = fingers.clone().normalize().negate();
  const x = back.clone().sub(y.clone().multiplyScalar(back.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

