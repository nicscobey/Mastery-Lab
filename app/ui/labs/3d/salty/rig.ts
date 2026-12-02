import * as THREE from "three";
import { FORE, SHOULDER, UPPER, deltoidSdf, forearmSdf, paintBody, trunkSdf, upperShaftSdf } from "./body";
import { furAttributes } from "./fur";
import { COLORS } from "./head";
import { ellipsoid, mix, roundCone, smin, smoothstep, type Sdf } from "./sdf";
import { skinnedSdfGeometry, toBone, type BonedSdf } from "./skin";

// Salty's arms and paws: the pose math (two-bone IK for the arms, how the
// paws turn and curl), and, for plush fur, his skeleton and the skinned
// body and paws that bend with it.
//
// Space: Salty's own (x to his left, y up from the waist, z toward the
// student), the torso at rest.

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- paw poses

type Digit = [number, number];
/** Curl at each knuckle (index; the other two fingers), and the thumb: [splay, base, tip]. */
export type PawPose = { index: Digit; fingers: Digit; thumb: [number, number, number] };
export const POSES = {
  relaxed: { index: [0.45, 0.4], fingers: [0.5, 0.45], thumb: [0.45, 0.25, 0.2] },
  drape: { index: [0.85, 0.5], fingers: [0.95, 0.55], thumb: [0.3, 0.35, 0.25] },
  /** Flat on top of the rail, fingers curled down over its front edge. */
  rail: { index: [1.25, 0.65], fingers: [1.3, 0.7], thumb: [0.2, 0.55, 0.45] },
  open: { index: [0.06, 0.04], fingers: [0.08, 0.05], thumb: [0.9, 0.05, 0] },
  fist: { index: [1.45, 1.6], fingers: [1.5, 1.6], thumb: [0.25, 0.85, 0.7] },
  point: { index: [0.02, 0.02], fingers: [1.5, 1.6], thumb: [0.3, 0.75, 0.55] },
  thumbs: { index: [1.45, 1.6], fingers: [1.5, 1.6], thumb: [1.5, 0, 0] },
  chin: { index: [1.0, 1.1], fingers: [1.15, 1.2], thumb: [0.4, 0.45, 0.3] },
  scratch: { index: [0.7, 0.8], fingers: [0.75, 0.85], thumb: [0.5, 0.3, 0.2] },
} satisfies Record<string, PawPose>;

/** The paw's layout (before PAW_SCALE): back of the paw +z, fingers down −y from the wrist. */
export const PAW_SCALE = 1.3;
export const PAW = {
  /** Knuckles: height and depth; each finger's offset across (thumb side first) and fan angle. */
  knuckleY: -0.05,
  knuckleZ: -0.002,
  fingerX: 0.0195,
  fan: 0.09,
  phalanx: [0.019, 0.014],
  fingerR: [0.0086, 0.0079],
  thumbAt: [0.026, -0.02, -0.006],
  thumbPhalanx: [0.016, 0.012],
  thumbR: [0.0094, 0.0086],
};

// ---------------------------------------------------------------- arms

export type ArmGoal = { wrist: THREE.Vector3; fingers: THREE.Vector3; palm: THREE.Vector3; pole: THREE.Vector3; pose: PawPose };

/**
 * Paws resting on the service rail in front of him: its top is at y ≈ 0.12
 * and its front edge at z ≈ 0.364 (his space). The palm lies flat on top
 * (back of the paw up), knuckles at the edge, fingers curled down over it.
 */
export function restGoal(s: number): ArmGoal {
  // Wrist far enough forward that the knuckles (about 6.5 cm on) reach the
  // edge, so the curled fingers hang over it rather than into the top.
  return { wrist: v(s * 0.205, 0.153, 0.31), fingers: v(s * 0.04, -0.12, 1), palm: v(0, -1, 0.05), pole: v(s * 0.8, -0.3, -0.5), pose: POSES.rail };
}

/** Two-bone IK: the elbow, given shoulder, wrist target, bone lengths and the way the elbow should point. */
export function solveElbow(shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, outWrist: THREE.Vector3, outElbow: THREE.Vector3) {
  const d = target.clone().sub(shoulder);
  const dist = THREE.MathUtils.clamp(d.length(), Math.abs(UPPER - FORE) + 0.01, UPPER + FORE - 0.002);
  const dir = d.normalize();
  outWrist.copy(shoulder).addScaledVector(dir, dist);
  const along = (UPPER * UPPER - FORE * FORE + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  outElbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(bend, h);
}

const tmpM = new THREE.Matrix4();
/** Rotation taking local −y to `down` (and local +z as near `front` as it can). */
export function aimDown(q: THREE.Quaternion, down: THREE.Vector3, front: THREE.Vector3) {
  const y = down.clone().normalize().negate();
  const z = front.clone().addScaledVector(y, -front.dot(y));
  if (z.lengthSq() < 1e-8) z.set(0, 0, 1).addScaledVector(y, -y.z);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return q.setFromRotationMatrix(tmpM.makeBasis(x, y, z));
}

/** How the paw turns: fingers carry on from the forearm a little, so the wrist never looks broken. */
export function pawQuaternion(q: THREE.Quaternion, wrist: THREE.Vector3, elbow: THREE.Vector3, fingers: THREE.Vector3, palm: THREE.Vector3) {
  const forearm = wrist.clone().sub(elbow).normalize();
  const dir = forearm.multiplyScalar(0.3).addScaledVector(fingers, 0.7).normalize();
  return aimDown(q, dir, palm.clone().negate());
}

/** An arm posed: joint positions and bone rotations (Salty's space). */
export type ArmPose = {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  upperQ: THREE.Quaternion;
  foreQ: THREE.Quaternion;
  pawQ: THREE.Quaternion;
};

/** Solves an arm for a goal (the torso at rest unless given). */
export function solveArm(side: number, goal: Pick<ArmGoal, "wrist" | "fingers" | "palm" | "pole">, out: ArmPose, torso?: THREE.Matrix4) {
  out.shoulder.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
  if (torso) out.shoulder.applyMatrix4(torso);
  solveElbow(out.shoulder, goal.wrist, goal.pole, out.wrist, out.elbow);
  const front = v(0, 0, 1);
  aimDown(out.upperQ, out.elbow.clone().sub(out.shoulder), front);
  aimDown(out.foreQ, out.wrist.clone().sub(out.elbow), front);
  pawQuaternion(out.pawQ, out.wrist, out.elbow, goal.fingers.clone().normalize(), goal.palm.clone().normalize());
  return out;
}
export const newArmPose = (): ArmPose => ({
  shoulder: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  wrist: new THREE.Vector3(),
  upperQ: new THREE.Quaternion(),
  foreQ: new THREE.Quaternion(),
  pawQ: new THREE.Quaternion(),
});

// ---------------------------------------------------------------- skeleton (plush)

/** Bones of each arm, in order. */
export const ARM_BONE = { shoulder: 0, upper: 1, fore: 2, hand: 3, digitA: (i: number) => 4 + i * 2, digitB: (i: number) => 5 + i * 2, thumbA: 10, thumbB: 11 } as const;
const PER_ARM = 12;
/** All bones: the torso, then each arm (left, side −1; then right). */
export const BONE_COUNT = 1 + 2 * PER_ARM;
export const boneOf = (arm: number, k: number) => 1 + arm * PER_ARM + k;
export const ARM_SIDES = [-1, 1];
/** How far the shoulder bone turns with the upper arm: the rest stays with the torso. */
export const SHOULDER_FOLLOW = 0.45;

export type Skeleton = { bones: THREE.Bone[]; root: THREE.Group };

/** The bones: torso, shoulders, upper arms and forearms in Salty's space; each paw's fingers under its hand. */
export function createSkeleton(): Skeleton {
  const root = new THREE.Group();
  const bones = Array.from({ length: BONE_COUNT }, () => new THREE.Bone());
  root.add(bones[0]);
  ARM_SIDES.forEach((side, arm) => {
    const b = (k: number) => bones[boneOf(arm, k)];
    root.add(b(ARM_BONE.shoulder), b(ARM_BONE.upper), b(ARM_BONE.fore), b(ARM_BONE.hand));
    const t = -side;
    [t, 0, -t].forEach((x, i) => {
      const a = b(ARM_BONE.digitA(i));
      const tip = b(ARM_BONE.digitB(i));
      a.position.set(x * PAW.fingerX, PAW.knuckleY, PAW.knuckleZ).multiplyScalar(PAW_SCALE);
      tip.position.set(0, -PAW.phalanx[0], 0).multiplyScalar(PAW_SCALE);
      b(ARM_BONE.hand).add(a);
      a.add(tip);
    });
    const ta = b(ARM_BONE.thumbA);
    const tb = b(ARM_BONE.thumbB);
    ta.position.set(t * PAW.thumbAt[0], PAW.thumbAt[1], PAW.thumbAt[2]).multiplyScalar(PAW_SCALE);
    tb.position.set(0, -PAW.thumbPhalanx[0], 0).multiplyScalar(PAW_SCALE);
    b(ARM_BONE.hand).add(ta);
    ta.add(tb);
  });
  return { bones, root };
}

const tmpQ = new THREE.Quaternion();
/** Curls a paw's fingers and thumb. */
export function posePaw(bones: THREE.Bone[], arm: number, pose: PawPose) {
  const side = ARM_SIDES[arm];
  const b = (k: number) => bones[boneOf(arm, k)];
  const t = -side;
  [t, 0, -t].forEach((x, i) => {
    const [a, tip] = i === 1 ? pose.index : pose.fingers;
    // Fingers fan out a little (index, middle, outer: the thumb side first).
    b(ARM_BONE.digitA(i)).rotation.set(a, 0, x * PAW.fan, "ZYX");
    b(ARM_BONE.digitB(i)).rotation.set(tip, 0, 0);
  });
  const [splay, a, tip] = pose.thumb;
  b(ARM_BONE.thumbA).rotation.set(a, 0, -side * splay, "ZYX");
  b(ARM_BONE.thumbB).rotation.set(tip, 0, 0);
}

/** Places an arm's bones: the shoulder bone part way between the torso and the upper arm (so the deltoid stays rounded over the shoulder). */
export function poseArmBones(bones: THREE.Bone[], arm: number, p: ArmPose, torsoQ: THREE.Quaternion, restUpperQ: THREE.Quaternion) {
  const b = (k: number) => bones[boneOf(arm, k)];
  const shoulder = b(ARM_BONE.shoulder);
  shoulder.position.copy(p.shoulder);
  // The upper arm's turn away from its rest (beyond the torso's), and part of it.
  tmpQ.copy(torsoQ).multiply(restUpperQ).invert().premultiply(p.upperQ);
  shoulder.quaternion.identity().slerp(tmpQ, SHOULDER_FOLLOW).multiply(torsoQ).multiply(restUpperQ);
  b(ARM_BONE.upper).position.copy(p.shoulder);
  b(ARM_BONE.upper).quaternion.copy(p.upperQ);
  b(ARM_BONE.fore).position.copy(p.elbow);
  b(ARM_BONE.fore).quaternion.copy(p.foreQ);
  b(ARM_BONE.hand).position.copy(p.wrist);
  b(ARM_BONE.hand).quaternion.copy(p.pawQ);
}

/** The pose the skinned meshes are sculpted in: paws on the rail, fingers a little open (so they mesh apart). */
export const SCULPT_PAW: PawPose = { index: [0.35, 0.3], fingers: [0.35, 0.3], thumb: [0.5, 0.3, 0.2] };

/** Poses a skeleton in its rest (sculpting) pose; returns the arm poses and each bone's rest transform. */
export function restPose(sk: Skeleton) {
  const arms = ARM_SIDES.map((side) => solveArm(side, restGoal(side), newArmPose()));
  sk.bones[0].position.set(0, 0, 0);
  sk.bones[0].quaternion.identity();
  arms.forEach((p, arm) => {
    poseArmBones(sk.bones, arm, p, new THREE.Quaternion(), p.upperQ);
    posePaw(sk.bones, arm, SCULPT_PAW);
  });
  sk.root.updateMatrixWorld(true);
  return { arms, matrices: sk.bones.map((b) => b.matrixWorld.clone()) };
}

// ---------------------------------------------------------------- skinned geometry (plush)

const lying = (n: THREE.Vector3, d: THREE.Vector3, k: number) => {
  const f = d.clone().addScaledVector(n, -d.dot(n));
  return f.lengthSq() < 1e-8 ? f : f.normalize().multiplyScalar(k);
};

/** Distance from p to the segment a–b. */
function segment(px: number, py: number, pz: number, a: THREE.Vector3, b: THREE.Vector3) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const t = THREE.MathUtils.clamp(((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / (abx * abx + aby * aby + abz * abz), 0, 1);
  return Math.hypot(px - a.x - abx * t, py - a.y - aby * t, pz - a.z - abz * t);
}

/**
 * The torso and both arms as one surface: the trunk, and each arm's deltoid,
 * upper arm and forearm, each in its own bone's space. They blend smoothly
 * at the shoulder (widely) and elbow, and only just touch elsewhere (so an
 * arm resting near the body doesn't fuse to it).
 */
/** The body's distance field in the rest pose (bones: see plushBodyGeometry). */
export function plushBodySdf(rest: THREE.Matrix4[]) {
  const trunk = trunkSdf();
  const deltoid = deltoidSdf();
  const upper = upperShaftSdf();
  const fore = forearmSdf();
  const arms = ARM_SIDES.map((_, arm) => {
    const joint = new THREE.Vector3().setFromMatrixPosition(rest[boneOf(arm, ARM_BONE.upper)]);
    const elbow = new THREE.Vector3().setFromMatrixPosition(rest[boneOf(arm, ARM_BONE.fore)]);
    const wrist = new THREE.Vector3().setFromMatrixPosition(rest[boneOf(arm, ARM_BONE.hand)]);
    return {
      joint,
      elbow,
      wrist,
      s: toBone(rest[boneOf(arm, ARM_BONE.shoulder)]),
      u: toBone(rest[boneOf(arm, ARM_BONE.upper)]),
      f: toBone(rest[boneOf(arm, ARM_BONE.fore)]),
    };
  });
  const q: [number, number, number] = [0, 0, 0];
  const sdf: BonedSdf = (x, y, z, out) => {
    let d = trunk(x, y, z);
    if (out) out[0] = d;
    arms.forEach((a, arm) => {
      // Far from this arm: skip it.
      const near = Math.min(segment(x, y, z, a.joint, a.elbow), segment(x, y, z, a.elbow, a.wrist));
      if (near > 0.15) return;
      a.s(x, y, z, q);
      const ds = deltoid(q[0], q[1], q[2]);
      a.u(x, y, z, q);
      const du = upper(q[0], q[1], q[2]);
      a.f(x, y, z, q);
      const df = fore(q[0], q[1], q[2]);
      const limb = smin(smin(du, df, 0.03), ds, 0.04);
      // A wide blend where the arm meets the shoulder; elsewhere they barely merge.
      const k = 0.008 + 0.05 * smoothstep(0.17, 0.07, Math.hypot(x - a.joint.x, y - a.joint.y, z - a.joint.z));
      d = smin(d, limb, k);
      if (out) {
        out[boneOf(arm, ARM_BONE.shoulder)] = ds;
        out[boneOf(arm, ARM_BONE.upper)] = du;
        out[boneOf(arm, ARM_BONE.fore)] = df;
      }
    });
    return d;
  };
  return { sdf, arms };
}

export function plushBodyGeometry(rest: THREE.Matrix4[], h: number) {
  const { sdf, arms } = plushBodySdf(rest);
  const softness = Array.from({ length: BONE_COUNT }, () => 0.014);
  softness[0] = 0.02;
  const geometry = skinnedSdfGeometry(sdf, BONE_COUNT, softness, [-0.56, -0.2, -0.2], [0.56, 0.66, 0.42], h);

  // Fur: the torso painted as before; the arms gray, whitening toward the
  // wrists, fluffier there; fur lying down each bone.
  const weights = geometry.getAttribute("skinWeight");
  const indices = geometry.getAttribute("skinIndex");
  const down = rest.map((m) => new THREE.Vector3(0, -1, 0).transformDirection(m));
  let vertex = 0;
  furAttributes(geometry, (p, n) => {
    const i = vertex;
    vertex += 1;
    let armW = 0;
    const flow = new THREE.Vector3();
    for (let k = 0; k < 4; k += 1) {
      const bone = indices.getComponent(i, k);
      const w = weights.getComponent(i, k);
      if (bone === 0 || w === 0) continue;
      armW += w;
      flow.addScaledVector(down[bone], w);
    }
    const body = paintBody(p, n);
    if (armW < 0.001) return body;
    const arm = arms[p.x < 0 ? 0 : 1];
    const cuff = forearmCuff(p, n, arm.elbow, arm.wrist);
    const color = COLORS.gray.clone().lerp(COLORS.white, cuff);
    const length = mix(0.0095, 0.013, cuff);
    return {
      color: body.color.clone().lerp(color, armW),
      length: mix(body.length, length, armW),
      flow: lying(n, flow.normalize(), 0.8).lerp(body.flow, 1 - armW),
    };
  });
  return geometry;
}

/**
 * The white cuff on the lower forearm (0 gray … 1 white): it fades in toward
 * the wrist with a soft, slightly ragged edge, like fur markings. Shared by
 * the body and the paw (whose wrist overlaps the forearm's end), so both
 * meshes are painted the same where they meet.
 */
function forearmCuff(p: THREE.Vector3, n: THREE.Vector3, elbow: THREE.Vector3, wrist: THREE.Vector3) {
  const axis = new THREE.Vector3().subVectors(wrist, elbow);
  const along = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, elbow).dot(axis) / axis.lengthSq(), 0, 1);
  const ragged = 0.05 * Math.sin(n.x * 7 + n.z * 5) + 0.03 * Math.sin(n.y * 11 - n.x * 4);
  return smoothstep(0.42, 0.92, along + ragged);
}

/** A capsule from a bone's origin down −y. */
const capsule = (length: number, r: number): Sdf => roundCone([0, 0, 0], [0, -length, 0], r, r * 0.92);

/**
 * A paw (one arm's): palm, three two-jointed fingers and a thumb, plus a
 * wrist that blends into the end of the forearm (weighted to it, so the
 * wrist bends smoothly). Sculpted with the fingers a little open; they're
 * kept apart except at the knuckles, where they join the palm.
 */
export function plushPawGeometry(rest: THREE.Matrix4[], arm: number, h: number) {
  const S = PAW_SCALE;
  const handRest = rest[boneOf(arm, ARM_BONE.hand)];
  const toHand = toBone(handRest);
  // Each digit bone, in hand space.
  const handInv = handRest.clone().invert();
  const local = (k: number) => toBone(handInv.clone().multiply(rest[boneOf(arm, k)]));
  const palm = ellipsoid([0, -0.026 * S, 0.001 * S], [0.03 * S, 0.033 * S, 0.0165 * S]);
  const heel = ellipsoid([0, -0.006 * S, -0.004 * S], [0.024 * S, 0.016 * S, 0.014 * S]);
  const wrist = roundCone([0, 0.045, 0], [0, -0.004, 0], 0.029, 0.026);
  const fore = toBone(handInv.clone().multiply(rest[boneOf(arm, ARM_BONE.fore)]));
  const forearm = forearmSdf();
  const digits = [0, 1, 2].map((i) => ({
    a: local(ARM_BONE.digitA(i)),
    b: local(ARM_BONE.digitB(i)),
    boneA: boneOf(arm, ARM_BONE.digitA(i)),
    boneB: boneOf(arm, ARM_BONE.digitB(i)),
    sdfA: capsule(PAW.phalanx[0] * S, PAW.fingerR[0] * S),
    sdfB: capsule(PAW.phalanx[1] * S, PAW.fingerR[1] * S),
  }));
  const thumb = {
    a: local(ARM_BONE.thumbA),
    b: local(ARM_BONE.thumbB),
    boneA: boneOf(arm, ARM_BONE.thumbA),
    boneB: boneOf(arm, ARM_BONE.thumbB),
    sdfA: capsule(PAW.thumbPhalanx[0] * S, PAW.thumbR[0] * S),
    sdfB: capsule(PAW.thumbPhalanx[1] * S, PAW.thumbR[1] * S),
  };
  const q: [number, number, number] = [0, 0, 0];
  const hand = boneOf(arm, ARM_BONE.hand);
  const foreBone = boneOf(arm, ARM_BONE.fore);
  // In hand space (the mesh is moved to Salty's space afterwards).
  const sdf: BonedSdf = (x, y, z, out) => {
    const dp = smin(palm(x, y, z), heel(x, y, z), 0.01 * S);
    // The wrist: the forearm's end, met by a short neck from the paw.
    fore(x, y, z, q);
    const df = forearm(q[0], q[1], q[2]);
    const dw = wrist(x, y, z);
    let d = smin(dp, smin(dw, df, 0.02), 0.015);
    if (out) {
      out[hand] = Math.min(dp, dw + 0.004);
      out[foreBone] = df;
    }
    let fingers = Infinity;
    for (const g of [...digits, thumb]) {
      g.a(x, y, z, q);
      const da = g.sdfA(q[0], q[1], q[2]);
      // Blend into the palm only near the knuckle (q[1] is how far along the finger).
      const knuckle = smoothstep(0.012 * S, 0, -q[1]);
      g.b(x, y, z, q);
      const db = g.sdfB(q[0], q[1], q[2]);
      const digit = smin(da, db, 0.004 * S);
      d = smin(d, digit, 0.0015 + 0.009 * S * knuckle);
      fingers = Math.min(fingers, digit);
      if (out) {
        out[g.boneA] = da;
        out[g.boneB] = db;
      }
    }
    return Math.min(d, smin(d, fingers, 0.001));
  };
  const softness = Array.from({ length: BONE_COUNT }, () => 0.003);
  softness[foreBone] = 0.012;
  softness[hand] = 0.006;
  const R = 0.11;
  const geometry = skinnedSdfGeometry(sdf, BONE_COUNT, softness, [-R * 0.7, -R, -R * 0.5], [R * 0.7, 0.07, R * 0.5], h);
  // Into Salty's space.
  geometry.applyMatrix4(handRest);
  const handDown = new THREE.Vector3(0, -1, 0).transformDirection(handRest);
  const elbow = new THREE.Vector3().setFromMatrixPosition(rest[foreBone]);
  const wristAt = new THREE.Vector3().setFromMatrixPosition(handRest);
  let vertex = 0;
  const foreW = (i: number) => {
    let w = 0;
    for (let k = 0; k < 4; k += 1) if (geometry.getAttribute("skinIndex").getComponent(i, k) === foreBone) w += geometry.getAttribute("skinWeight").getComponent(i, k);
    return w;
  };
  furAttributes(geometry, (p, n) => {
    const i = vertex;
    vertex += 1;
    const local3: [number, number, number] = [0, 0, 0];
    toHand(p.x, p.y, p.z, local3);
    // Fluffier at the wrist (meeting the forearm's cuff), short on the paw.
    // Up the forearm it's painted like the body there (the two overlap).
    const wristW = Math.max(foreW(i), smoothstep(-0.005, 0.03, local3[1]));
    const fw = foreW(i);
    const cuff = forearmCuff(p, n, elbow, wristAt);
    return {
      color: COLORS.white.clone().lerp(COLORS.gray.clone().lerp(COLORS.white, cuff), fw),
      length: mix(mix(0.0035, 0.012, wristW), mix(0.0095, 0.013, cuff), fw),
      flow: lying(n, handDown, 0.8),
    };
  });
  return geometry;
}
