"use client";

import { ContactShadows, Environment, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";
import { balanceShows, levelML, type Bench } from "@/lib/labs/density/model";
import { BALANCE } from "../3d/equipment/balance/index";
import { Balance, WeighBoat } from "../3d/equipment/balance/model";
import { Beaker } from "../3d/equipment/beaker/model";
import { SafetyGoggles } from "../3d/equipment/goggles/model";
import { cylinderLevelY } from "../3d/equipment/graduated-cylinder/index";
import { GraduatedCylinder } from "../3d/equipment/graduated-cylinder/model";
import { MetalSample, SampleDish } from "../3d/equipment/sample-dish/model";
import { WashBottle } from "../3d/equipment/wash-bottle/model";
import { ReadyProbe } from "../3d/lab-loading";
import { PickLabel, usePick } from "../3d/pick";
import type { Quality } from "../3d/quality";
import { Room } from "../3d/room";

// The density bench in 3D (docs/labs/density-lab.md §4): balance, sample
// dish, graduated cylinder, beaker of water, wash bottle, paper towel and
// goggles, in the shared room. It only draws the bench state (the model
// decides everything); things glide to where the state puts them. No hands
// yet: they come with the density lab's grips.

export type DensityView = "overview" | "balance" | "cylinder";

const HDRI = "/labs/titration/empty_play_room_1k.hdr";

/** Where everything stands on the bench (bench top y = 0). */
export const SPOTS = {
  balance: new THREE.Vector3(-0.3, 0, -0.08),
  dish: new THREE.Vector3(-0.3, 0, 0.16),
  cylinder: new THREE.Vector3(0.04, 0, -0.02),
  beaker: new THREE.Vector3(0.19, 0, -0.13),
  washBottle: new THREE.Vector3(0.3, 0, -0.04),
  towel: new THREE.Vector3(0.18, 0, 0.16),
  goggles: new THREE.Vector3(-0.06, 0, 0.2),
  /** The weigh boat, lifted off the balance with its sample: beside the cylinder. */
  carried: new THREE.Vector3(-0.08, 0, 0.06),
};

/** The water in the beaker: it starts at 200 mL and gives what's poured from it. */
export const BEAKER_START_ML = 200;

export type SceneProps = {
  bench: Bench;
  beakerML: number;
  view: DensityView;
  quality: Quality;
  onDecline: () => void;
  onReady: () => void;
};

export function DensityCanvas(props: SceneProps) {
  return (
    <Canvas
      shadows="soft"
      dpr={props.quality === "high" ? [1, 2] : props.quality === "medium" ? [1, 1.35] : 1}
      gl={{ alpha: false, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true }}
      camera={{ fov: 32, near: 0.01, far: 30, position: VIEWS.overview(0).pos.toArray() }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = 0.95;
      }}
    >
      <PerformanceMonitor onDecline={props.onDecline} bounds={() => [40, 58]} ms={300} iterations={10} flipflops={3} />
      <Scene {...props} />
    </Canvas>
  );
}

// ---------------------------------------------------------------- camera

/** Each view's camera, given the cylinder's level (eye level follows the meniscus). */
const VIEWS: Record<DensityView, (levelML: number) => { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  overview: () => ({ pos: new THREE.Vector3(0, 0.55, 1.05), target: new THREE.Vector3(0, 0.07, -0.02) }),
  balance: () => ({ pos: new THREE.Vector3(SPOTS.balance.x, 0.27, SPOTS.balance.z + 0.42), target: new THREE.Vector3(SPOTS.balance.x, 0.05, SPOTS.balance.z) }),
  cylinder: (mL) => {
    // Eye level with the bottom of the meniscus: no parallax.
    const y = cylinderLevelY(mL);
    return { pos: new THREE.Vector3(SPOTS.cylinder.x, y, SPOTS.cylinder.z + 0.16), target: new THREE.Vector3(SPOTS.cylinder.x, y, SPOTS.cylinder.z) };
  },
};

function CameraRig({ view, levelML }: { view: DensityView; levelML: number }) {
  const { camera } = useThree();
  const target = useRef(VIEWS.overview(0).target.clone());
  useFrame((_, dt) => {
    const goal = VIEWS[view](levelML);
    const k = 1 - Math.exp(-dt * 5);
    camera.position.lerp(goal.pos, k);
    target.current.lerp(goal.target, k);
    camera.lookAt(target.current);
  });
  return null;
}

// ---------------------------------------------------------------- moving things

/** A group that glides to `to` (and `turn`, about z) rather than jumping. */
function Glide({ to, turn = 0, children }: { to: THREE.Vector3; turn?: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const first = useRef(true);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    if (first.current) {
      g.position.copy(to);
      g.rotation.z = turn;
      first.current = false;
      return;
    }
    const k = 1 - Math.exp(-dt * 7);
    g.position.lerp(to, k);
    g.rotation.z += (turn - g.rotation.z) * k;
  });
  return <group ref={ref}>{children}</group>;
}

// ---------------------------------------------------------------- the bench

function Scene(props: SceneProps) {
  const { bench } = props;
  const level = levelML(bench);
  const shows = balanceShows(bench);
  const text = shows.showing.toFixed(2);
  const balanceReading = useMemo(() => () => ({ text, steady: shows.steady }), [text, shows.steady]);
  const boatOnPan = bench.boat;
  const pan = SPOTS.balance.clone().add(new THREE.Vector3(0, BALANCE.pan.top, BALANCE.pan.z));
  const boatAt = boatOnPan ? pan : SPOTS.carried;
  return (
    <>
      <Environment files={HDRI} environmentIntensity={0.62} />
      <directionalLight position={[-0.25, 2.4, 0.55]} intensity={1.15} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.015} />
      <color attach="background" args={["#dfe4ea"]} />
      <hemisphereLight args={["#eef3f8", "#b9c2cb", 0.3]} />
      <Suspense fallback={null}>
        <Room quality={props.quality} />
      </Suspense>

      <group position={SPOTS.balance}>
        <Balance x={0} z={0} reading={balanceReading} boat={null} />
      </group>
      <Glide to={boatAt}>
        <Boat />
      </Glide>

      <group position={SPOTS.dish}>
        <SampleDish />
      </group>
      <Towel />
      <group position={SPOTS.cylinder}>
        <GraduatedCylinder levelML={level} quality={props.quality} />
      </group>
      <group position={SPOTS.beaker}>
        <Beaker mL={props.beakerML} quality={props.quality} />
      </group>
      <group position={SPOTS.washBottle} rotation={[0, -0.9, 0]}>
        <WashBottle />
      </group>
      {!bench.goggles && <Goggles />}

      {bench.samples.map((s, i) => (
        <Glide key={i} to={sampleSpot(bench, i, pan)} turn={0}>
          <MetalSample id={`sample-${i + 1}`} volumeML={bench.r.samples[i].volumeML} upright={s.at === "cylinder"} wet={s.wet} />
        </Glide>
      ))}

      <ContactShadows position={[0, 0.0004, 0]} scale={[1.4, 0.8]} far={0.3} blur={3} opacity={0.32} resolution={1024} />
      <CameraRig view={props.view} levelML={level} />
      <PickLabel />
      <ReadyProbe onReady={props.onReady} />
    </>
  );
}

/** Where sample `i` is drawn: in the dish, in the boat (on the pan or carried), standing in the cylinder, or on the towel. */
function sampleSpot(bench: Bench, i: number, pan: THREE.Vector3): THREE.Vector3 {
  const s = bench.samples[i];
  const across = (i - 1) * 0.038;
  switch (s.at) {
    case "dish":
      return SPOTS.dish.clone().add(new THREE.Vector3(0, 0.003, across));
    case "balance":
      return pan.clone().add(new THREE.Vector3(0, 0.002, 0));
    case "carried":
      return SPOTS.carried.clone().add(new THREE.Vector3(0, 0.002, 0));
    case "cylinder":
      // Standing on the floor of the cylinder (the rod is narrower than the bore).
      return SPOTS.cylinder.clone().add(new THREE.Vector3(0, cylinderLevelY(0), 0));
    case "towel":
      return SPOTS.towel.clone().add(new THREE.Vector3(0, 0.002, across * 0.9));
  }
}

function Boat() {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("boat", ref);
  return (
    <group ref={ref} {...pick}>
      <WeighBoat />
    </group>
  );
}

function Towel() {
  const ref = useRef<THREE.Mesh>(null);
  const pick = usePick("towel", ref);
  return (
    <mesh ref={ref} {...pick} position={[SPOTS.towel.x, 0.0008, SPOTS.towel.z]} rotation={[-Math.PI / 2, 0, 0.05]} receiveShadow>
      <planeGeometry args={[0.2, 0.15]} />
      <meshStandardMaterial color="#f7f6f1" roughness={0.95} />
    </mesh>
  );
}

function Goggles() {
  const ref = useRef<THREE.Group>(null);
  const pick = usePick("goggles", ref);
  return (
    <group ref={ref} {...pick}>
      <SafetyGoggles x={SPOTS.goggles.x} z={SPOTS.goggles.z} yaw={0.3} />
    </group>
  );
}

