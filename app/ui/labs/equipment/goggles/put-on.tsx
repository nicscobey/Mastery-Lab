"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { NEAR } from "../../shell/hands/first-person";
import { hold } from "../../shell/hands/holding";
import { Q, between, up, world, type Key } from "../../shell/hands/keyframes";
import { usePick } from "../../shell/pick";
import { GOGGLES_PINCH } from "./index";
import { SafetyGoggles } from "./model";

// The goggles in any lab with BenchHands (shell/hands/bench-hands.tsx): they
// lie on the bench until they're worn, then the student's hand lifts them to
// their eyes. Goes after the camera (LabStage's `afterCamera`), before the
// hands: at the end they ride with it.

/** The hand hasn't lifted them yet: a lab's camera can wait to see it. */
export const gogglesReach = { on: false };

export function Goggles({ at, yaw, size = 1, worn, onWorn }: { at: THREE.Vector3; yaw: number; /** How much of their real size they're drawn on the bench. */ size?: number; worn: boolean; /** They've reached the student's eyes. */ onWorn?: () => void }) {
  const camera = useThree((s) => s.camera);
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("goggles", ref);
  const keys = useMemo((): Key[] => {
    const lying = world(at, Q(0, yaw));
    // Off the bench, up in front of the face, and onto the eyes (camera space: the lens faces away).
    return [
      { t: 0, pose: lying, curl: 1 },
      { t: 0.25, pose: world(up(at, 0.1), lying.q), curl: 1 },
      { t: 0.75, pose: { p: new THREE.Vector3(0.01, -0.11, -0.42), q: Q(0, Math.PI), space: "camera" }, curl: 1 },
      { t: 1.15, pose: { p: new THREE.Vector3(0, -0.035, -0.15), q: Q(0, Math.PI), space: "camera" }, curl: 1 },
    ];
  }, [at, yaw]);
  const end = keys[3].t;
  const t = useRef(worn ? end : 0);
  const [a, b] = useMemo(() => [new THREE.Object3D(), new THREE.Object3D()], []);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    if (!worn) t.current = 0;
    else if (t.current < end) {
      if (hold("goggles", GOGGLES_PINCH, g)) t.current += Math.min(dt, 0.1);
      if (t.current >= end) onWorn?.();
    }
    gogglesReach.on = worn && t.current < keys[1].t;
    g.visible = t.current < end;
    const now = between(keys, t.current);
    for (const [key, out] of [[now.a, a], [now.b, b]] as const) {
      const { p, q, space } = key.pose as Exclude<Key["pose"], "idle">;
      if (space === "camera") {
        out.position.copy(p).multiplyScalar(NEAR).applyQuaternion(camera.quaternion).add(camera.position);
        out.quaternion.copy(camera.quaternion).multiply(q);
      } else {
        out.position.copy(p);
        out.quaternion.copy(q);
      }
      out.scale.setScalar(space === "camera" ? NEAR : size);
    }
    g.position.lerpVectors(a.position, b.position, now.k);
    g.quaternion.slerpQuaternions(a.quaternion, b.quaternion, now.k);
    g.scale.lerpVectors(a.scale, b.scale, now.k);
  });
  return (
    <group ref={ref} {...(worn ? {} : pick)}>
      <SafetyGoggles x={0} z={0} />
      <mesh position={[0, 0.03, 0]}>
        <boxGeometry args={[0.18, 0.06, 0.12]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
