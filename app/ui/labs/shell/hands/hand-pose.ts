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

/**
 * Holding the pipette (7 mm across, 22 mm at the bulb) upright: thumb,
 * index and middle fingers round the stem, the others clear of it. Fitted
 * with PIPETTE_POWER (equipment/pipette) by measuring the glove against
 * the pipette (lib/labs/titration/test/hand-fit.test.ts).
 */
export const PIPETTE_HOLD: Pose = {
  thumb: [0.648, 0.32, 0.34],
  thumbSwing: [1.617, 1.004, -0.353],
  index: [0, 0.84, 0.92, 0.5],
  middle: [0, 0.8, 0.88, 0.48],
  ring: [0, 0.66, 0.73, 0.4],
  pinky: [0, 0.43, 0.47, 0.26],
};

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
 * thumb and index finger, from opposite sides, the middle finger beside the
 * index and the ring and little fingers tucked. At curl 0.8 (holding) the
 * pads rest on the rubber; at 1 (a squeeze) they press 1.3–1.6 mm in and the
 * bulb squashes to match (squeezeOf). Fitted with the grip in hand-actions.ts
 * (GRIPS.indicator) by measuring the glove against the dropper and the bench
 * (hands/fit.ts); lib/labs/titration/test/dropper-grip.test.ts checks it.
 */
export const DROPPER: Pose = {
  thumb: [0.783, 0.377, 0.432],
  thumbSwing: [1.1, 0.926, -0.254],
  index: [0, 0.75, 1.047, 0.842],
  middle: [0, 0.931, 0.982, 0.272],
  ring: [0, 0.993, 1.04, 0.885],
  pinky: [0, 1.356, 0.808, 0.628],
};
/** The line between the pads (dropper space: from x toward z; across, left to right, with the grip's turn in hand-actions.ts): the bulb squashes along it. */
export const DROPPER_PINCH_YAW = -1.07;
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

