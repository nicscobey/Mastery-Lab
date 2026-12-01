"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { BURETTE, TILE_TOP } from "./geometry";

// First-person hands, built from capsules: a palm, three-segment fingers
// and an opposed thumb, a glove cuff and a lab-coat sleeve. Local frame:
// fingers point along +y, the palm faces +z, the forearm runs along −y.
// Right hands are drawn as-is; left hands are mirrored in x.

type Curl = [number, number, number];
type Pose = { fingers: [Curl, Curl, Curl, Curl]; spread: number; thumb: { yaw: number; curl: Curl } };

const POSES: Record<"grip" | "pinch" | "relaxed", Pose> = {
  // Wrapped around a flask neck.
  grip: { fingers: [[1.15, 1.0, 0.55], [1.2, 1.05, 0.6], [1.2, 1.05, 0.6], [1.15, 1.0, 0.5]], spread: 0.05, thumb: { yaw: 0.95, curl: [0.35, 0.45, 0.3] } },
  // Thumb and index pinching a stopcock handle.
  pinch: { fingers: [[0.55, 0.55, 0.35], [0.8, 0.9, 0.5], [1.0, 1.0, 0.55], [1.1, 1.0, 0.5]], spread: 0.08, thumb: { yaw: 0.65, curl: [0.25, 0.35, 0.25] } },
  relaxed: { fingers: [[0.3, 0.35, 0.2], [0.35, 0.4, 0.2], [0.4, 0.4, 0.25], [0.45, 0.45, 0.25]], spread: 0.1, thumb: { yaw: 0.5, curl: [0.15, 0.2, 0.15] } },
};

// Index, middle, ring, pinky: segment lengths (m) and base x.
const FINGERS: { x: number; lengths: [number, number, number]; r: number }[] = [
  { x: -0.027, lengths: [0.044, 0.026, 0.021], r: 0.0088 },
  { x: -0.009, lengths: [0.048, 0.029, 0.022], r: 0.009 },
  { x: 0.009, lengths: [0.045, 0.027, 0.021], r: 0.0086 },
  { x: 0.026, lengths: [0.035, 0.021, 0.018], r: 0.0077 },
];

function Segment({ length, radius, curl, material, children }: { length: number; radius: number; curl: number; material: THREE.Material; children?: React.ReactNode }) {
  return (
    <group rotation={[curl, 0, 0]}>
      <mesh position={[0, length / 2, 0]} material={material} castShadow>
        <capsuleGeometry args={[radius, Math.max(0.001, length - radius), 6, 12]} />
      </mesh>
      <group position={[0, length, 0]}>{children}</group>
    </group>
  );
}

function Finger({ lengths, r, curl, material }: { lengths: [number, number, number]; r: number; curl: Curl; material: THREE.Material }) {
  return (
    <Segment length={lengths[0]} radius={r} curl={curl[0]} material={material}>
      <Segment length={lengths[1]} radius={r * 0.93} curl={curl[1]} material={material}>
        <Segment length={lengths[2]} radius={r * 0.86} curl={curl[2]} material={material} />
      </Segment>
    </Segment>
  );
}

export function Hand({ pose, gloved, sleeve = 0.15 }: { pose: keyof typeof POSES; gloved: boolean; sleeve?: number }) {
  const p = POSES[pose];
  const skin = useMemo(
    () =>
      gloved
        ? new THREE.MeshPhysicalMaterial({ color: "#4a68d8", roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color("#9fb4ff"), sheenRoughness: 0.5, clearcoat: 0.15 })
        : new THREE.MeshPhysicalMaterial({ color: "#d9a88c", roughness: 0.6, sheen: 0.3, sheenColor: new THREE.Color("#ffd9c4") }),
    [gloved],
  );
  const coat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#f4f6f8", roughness: 0.85 }), []);
  return (
    <group>
      {/* Palm */}
      <RoundedBox args={[0.078, 0.088, 0.027]} radius={0.012} smoothness={4} material={skin} castShadow />
      {/* Fingers along the top of the palm */}
      {FINGERS.map((f, i) => (
        <group key={i} position={[f.x, 0.04, 0.002]} rotation={[0, 0, (i - 1.5) * -p.spread * 0.6]}>
          <Finger lengths={f.lengths} r={f.r} curl={p.fingers[i]} material={skin} />
        </group>
      ))}
      {/* Thumb from the lower index side, swung in front of the palm */}
      <group position={[-0.036, -0.018, 0.008]} rotation={[0.2, -p.thumb.yaw, 0.9]}>
        <Segment length={0.036} radius={0.0105} curl={p.thumb.curl[0]} material={skin}>
          <Segment length={0.03} radius={0.0098} curl={p.thumb.curl[1]} material={skin}>
            <Segment length={0.025} radius={0.0092} curl={p.thumb.curl[2]} material={skin} />
          </Segment>
        </Segment>
      </group>
      {/* Wrist, glove cuff, lab-coat sleeve */}
      <mesh position={[0, -0.055, 0]} rotation={[0, 0, 0]} material={skin} castShadow>
        <capsuleGeometry args={[0.026, 0.03, 6, 16]} />
      </mesh>
      {gloved && (
        <mesh position={[0, -0.085, 0]} material={skin}>
          <cylinderGeometry args={[0.031, 0.029, 0.04, 24]} />
        </mesh>
      )}
      <mesh position={[0, -0.1 - sleeve / 2, 0]} material={coat} castShadow>
        <cylinderGeometry args={[0.045, 0.05, sleeve, 24]} />
      </mesh>
    </group>
  );
}

/** A rotation from a palm-normal and finger direction (world), for the local frame above. */
function orient(fingers: THREE.Vector3, palm: THREE.Vector3): THREE.Euler {
  const y = fingers.clone().normalize();
  const z = palm.clone().sub(y.clone().multiplyScalar(palm.dot(y))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/**
 * The student's hands at the titration: right hand holding the flask neck
 * (ready to swirl), left hand on the stopcock handle (turns while drops fall).
 */
export function TitrationHands({ gloved, flowing }: { gloved: boolean; flowing: boolean }) {
  // Right hand: palm against the right of the neck, fingers wrapping round
  // behind it (their curl axis runs up the neck), forearm down toward the
  // front. Left hand: palm toward the burette, thumb and index on the
  // stopcock paddle, forearm down to the front-left.
  const right = useMemo(() => orient(new THREE.Vector3(-0.5, 0.5, -0.71), new THREE.Vector3(-0.85, 0, -0.5)), []);
  const left = useMemo(() => orient(new THREE.Vector3(0.3, 0.55, -0.78), new THREE.Vector3(1, 0, 0.1)), []);
  const leftRef = useRef<THREE.Group>(null);
  const rightRef = useRef<THREE.Group>(null);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    // Left hand rolls slightly with the stopcock; right hand swirls gently while drops fall.
    if (leftRef.current) {
      const goal = flowing ? -0.18 : 0;
      leftRef.current.rotation.z += (goal - leftRef.current.rotation.z) * (1 - Math.exp(-dt * 8));
    }
    if (rightRef.current) {
      const a = flowing ? 0.004 : 0;
      rightRef.current.position.set(Math.cos(t.current * 6) * a, 0, Math.sin(t.current * 6) * a);
    }
  });
  const neckY = TILE_TOP + 0.13;
  return (
    <group>
      <group ref={rightRef}>
        <group position={[0.036, neckY - 0.012, 0.014]} rotation={right} scale={0.88}>
          <Hand pose="grip" gloved={gloved} />
        </group>
      </group>
      <group position={[-0.046, BURETTE.stopcockY - 0.024, 0.024]} rotation={left} scale={0.88}>
        <group ref={leftRef} scale={[-1, 1, 1]}>
          <Hand pose="pinch" gloved={gloved} />
        </group>
      </group>
    </group>
  );
}
