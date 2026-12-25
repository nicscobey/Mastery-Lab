"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, useState } from "react";
import * as THREE from "three";
import { Beaker } from "../equipment/beaker/model";
import { cylinderLevelY } from "../equipment/graduated-cylinder/index";
import { GraduatedCylinder } from "../equipment/graduated-cylinder/model";
import { actionElapsed } from "../shell/hands/keyframes";
import { CYLINDER_MOUTH, SPOTS } from "./bench-layout";
import { ACTION_TIMES, RUNNING, SINK_LIP, SPLASH, shownAction, type DensityActionKind, type DensityHandAction } from "./density-actions";

// Water the student can see moving, as titration's is (titration/flow.tsx):
// a stream while something is poured, squeezed or emptied, levels that rise
// and fall rather than jump, and a splash when a sample is dropped in. Only
// pictures: how much water there is comes from the model.

/** `target`, reached over `seconds` rather than at once (the first value shows straight away). */
function useEased(target: number, seconds = 0.6): number {
  const [shown, setShown] = useState(target);
  const move = useRef({ from: target, to: target, t: seconds });
  useFrame((_, dt) => {
    const m = move.current;
    if (m.to !== target) Object.assign(m, { from: shown, to: target, t: 0 });
    if (m.t >= seconds) return;
    m.t = Math.min(seconds, m.t + Math.min(dt, 0.1));
    const k = m.t / seconds;
    setShown(k >= 1 ? target : m.from + (target - m.from) * k * k * (3 - 2 * k));
  });
  return shown;
}

/** What the beaker's label says. */
export const WATER_LABEL = ["DISTILLED", "WATER"] as const;

/** The cylinder and the beaker, their water rising and falling. Each redraws on its own while it does. */
export function EasedCylinder({ levelML, ...rest }: React.ComponentProps<typeof GraduatedCylinder>) {
  return <GraduatedCylinder levelML={useEased(levelML)} {...rest} />;
}
export function EasedBeaker({ mL, ...rest }: React.ComponentProps<typeof Beaker>) {
  return <Beaker mL={useEased(mL)} {...rest} />;
}

/** Where each stream leaves (its top), how wide it is, and where it lands. */
const STREAMS: Partial<Record<DensityActionKind, { top: THREE.Vector3; r: number; into: "cylinder" | "sink" }>> = {
  pour: { top: CYLINDER_MOUTH.clone().add(new THREE.Vector3(0.002, 0.006, 0)), r: 0.0026, into: "cylinder" },
  squeeze: { top: CYLINDER_MOUTH.clone().add(new THREE.Vector3(0, 0.014, 0)), r: 0.0012, into: "cylinder" },
  empty: { top: SINK_LIP, r: 0.0036, into: "sink" },
};
const SPLASH_DROPS = 14;

/** The streams and the splash, from the hand action's own clock. */
export function WaterInMotion({ action, levelML }: { action: DensityHandAction | null; levelML: number }) {
  const stream = useRef<THREE.Mesh>(null);
  const drops = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const a = shownAction(action);
    const t = a ? actionElapsed(a) : -1;
    const s = stream.current;
    if (s) {
      const run = a ? RUNNING[a.kind]?.find(([from, to]) => t >= from && t < to) : undefined;
      const how = a ? STREAMS[a.kind] : undefined;
      s.visible = !!run && !!how;
      if (run && how) {
        const foot = how.into === "sink" ? SPOTS.sink.y : cylinderLevelY(levelML);
        // It starts at the lip and falls; at the end its tail falls after it.
        const fall = Math.min(1, (t - run[0]) / 0.12);
        const tail = Math.max(0, 1 - (run[1] - t) / 0.12);
        const top = how.top.y - (how.top.y - foot) * tail;
        const bottom = how.top.y - (how.top.y - foot) * fall;
        s.position.set(how.top.x + Math.sin(performance.now() / 60) * 0.0002, (top + bottom) / 2, how.top.z);
        s.scale.set(how.r, Math.max(0.001, top - bottom), how.r);
      }
    }
    const since = a?.kind === "drop" ? t - ACTION_TIMES.drop.commit - SPLASH.after : -1;
    const flying = since >= 0 && since < SPLASH.lasts;
    drops.current.forEach((d, i) => {
      if (!d) return;
      const turn = i * 2.4;
      const out = 0.07 + 0.09 * ((i * 0.37) % 1);
      const y = CYLINDER_MOUTH.y + (0.75 + 0.55 * ((i * 0.61) % 1)) * since - 4.9 * since * since;
      d.visible = flying && y > 0;
      if (d.visible) d.position.set(CYLINDER_MOUTH.x + Math.cos(turn) * out * since, y, CYLINDER_MOUTH.z + Math.sin(turn) * out * since);
    });
  });
  return (
    <>
      <mesh ref={stream} visible={false} renderOrder={4}>
        <cylinderGeometry args={[1, 0.8, 1, 12, 1, true]} />
        <meshPhysicalMaterial color="#d8ecfa" transparent opacity={0.65} roughness={0} clearcoat={1} depthWrite={false} />
      </mesh>
      {Array.from({ length: SPLASH_DROPS }, (_, i) => (
        <mesh key={i} ref={(m) => void (drops.current[i] = m)} visible={false} renderOrder={4}>
          <sphereGeometry args={[0.0022 + 0.0012 * ((i * 0.53) % 1), 12, 10]} />
          <meshPhysicalMaterial color="#d8ecfa" transparent opacity={0.75} roughness={0} clearcoat={1} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}
