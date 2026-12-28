"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { TEST_OF, TOOL_IDS, toolText, type ToolId } from "@/lib/labs/investigation/bench";
import { TESTS } from "@/lib/labs/investigation/chem";
import type { TestId } from "@/lib/labs/investigation/constants";
import { Balance } from "../equipment/balance/model";
import type { CameraGoal, Orbit } from "../shell/camera-rig";
import { BenchHands } from "../shell/hands/bench-hands";
import { picks, type PickItem } from "../shell/pick";
import type { Quality } from "../shell/stage/quality";
import { LabStage } from "../shell/stage/stage";
import { AT, Beakers, Burner, Dish, FilterStand, Jar, Lighter, Loop, Rod, Squeeze, Tester, Water } from "./bench-things";
import { advance, balanceNow, playing, scene, settleLevels, type Scene } from "./scene";

// The investigation's bench: every tool for all six tests is out on it, on
// the shared stage. Clicking a thing tells the lab page, which asks the
// rules; the bench then plays what happened. The camera frames whatever the
// test is about, for the shape of the bench's own panel.

type Shot = { at: THREE.Vector3; w: number; h: number; tilt: number };
const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SHOTS = {
  all: { at: at(-0.02, 0.055, 0.03), w: 0.98, h: 0.42, tilt: 0.5 },
  tools: { at: at(0.075, 0.06, 0.05), w: 0.56, h: 0.36, tilt: 0.5 },
  flame: { at: at(0.135, 0.065, 0.06), w: 0.68, h: 0.36, tilt: 0.45 },
  balance: { at: at(-0.25, 0.08, 0), w: 0.42, h: 0.3, tilt: 0.5 },
  "close-water": { at: at(0, 0.042, 0.08), w: 0.2, h: 0.17, tilt: 0.42 },
  "close-conduct": { at: at(0.14, 0.07, 0.02), w: 0.42, h: 0.24, tilt: 0.38 },
  "close-flame": { at: at(0.4, 0.105, -0.02), w: 0.34, h: 0.36, tilt: 0.2 },
  "close-weigh": { at: at(-0.325, 0.09, 0.01), w: 0.31, h: 0.27, tilt: 0.55 },
} satisfies Record<string, Shot>;
type ShotId = keyof typeof SHOTS;
export const LIMITS = { yaw: 0.8, pitchMin: -0.25, pitchMax: 0.5, zoomMin: 0.4, zoomMax: 1.3 };

const CLOSE: Partial<Record<TestId, ShotId>> = { conduct: "close-conduct", flame: "close-flame", weigh: "close-weigh" };
const WORK: Partial<Record<TestId, ShotId>> = { weigh: "balance", flame: "flame" };
const shotFor = (s: Scene, whole: boolean, near: boolean): ShotId => (!s.testing || !s.test || whole ? "all" : near ? (CLOSE[s.test] ?? "close-water") : (WORK[s.test] ?? "tools"));

const HALF_FOV = Math.tan((16 * Math.PI) / 180);
/** Where the camera stands for a shot, so all of it fits a panel `shape` times as wide as it's tall. */
function place(s: Shot, shape: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const d = Math.max(s.w / 2 / (HALF_FOV * shape), s.h / 2 / HALF_FOV);
  return { target: s.at.clone(), pos: s.at.clone().add(at(0, Math.sin(s.tilt), Math.cos(s.tilt)).multiplyScalar(d)) };
}

function Playback({ onNear }: { onNear: (near: boolean) => void }) {
  const near = useRef(false);
  useEffect(() => {
    // A bench that's just been drawn shows where things are, without playing how they got there.
    playing.run = -1;
  }, []);
  useFrame((_, dt) => {
    const now = advance(dt);
    if (now !== near.current) {
      near.current = now;
      onNear(now);
    }
  }, -2);
  useFrame((_, dt) => settleLevels(dt), -1);
  return null;
}

/** The panel's shape, for the camera; and, for the browser tests, where a thing is on the page. */
function Panel({ shapeRef }: { shapeRef: React.RefObject<number> }) {
  const { size, camera, gl } = useThree();
  useEffect(() => {
    shapeRef.current = size.width / Math.max(1, size.height);
  }, [size, shapeRef]);
  useEffect(() => {
    Object.assign(window, {
      __labAt: (id: string) => {
        const object = picks.objects.get(id);
        if (!object) return null;
        const c = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { x: Math.round(r.x + ((c.x + 1) / 2) * r.width), y: Math.round(r.y + ((1 - c.y) / 2) * r.height) };
      },
    });
  }, [camera, gl]);
  return null;
}

const label = (tool: ToolId | "balance") => `Pick this test: ${TESTS[TEST_OF[tool]!].title.toLowerCase()}`;

export function BenchView({
  quality,
  orbit,
  fpsRef,
  onDecline,
  onReady,
  onTool,
  onTest,
}: {
  quality: Quality;
  orbit: React.RefObject<Orbit>;
  fpsRef: React.RefObject<HTMLSpanElement | null>;
  onDecline: () => void;
  onReady: () => void;
  onTool: (tool: ToolId) => void;
  onTest: (test: TestId) => void;
}) {
  const s = useSyncExternalStore(scene.subscribe, scene.get, scene.get);
  const [near, setNear] = useState(false);
  // "See the whole bench" lasts until the next step, or until something happens.
  const step = `${s.testing}:${s.test}:${near}`;
  const [wholeAt, setWholeAt] = useState<string | null>(null);
  const whole = wholeAt === step;
  const view = shotFor(s, whole, near);
  const shape = useRef(1.3);
  const start = useMemo(() => place(SHOTS.all, 1.3), []);
  const goal = useCallback((): CameraGoal => ({ ...place(SHOTS[view], shape.current), focusRange: view === "all" ? 3.5 : 1.2 }), [view]);
  const read = useCallback(() => {
    const r = balanceNow();
    return { text: r.grams.toFixed(2), steady: r.steady };
  }, []);

  useEffect(() => {
    const items: Record<string, PickItem> = {};
    if (s.choosing) {
      for (const [id, t] of Object.entries(TEST_OF) as [ToolId | "balance", TestId][]) if (!s.ran.includes(t)) items[id] = { label: label(id), activate: () => onTest(t) };
    } else if (s.testing && !s.done) {
      for (const id of TOOL_IDS) items[id] = { label: toolText(s.test, id), activate: () => onTool(id) };
    }
    picks.setItems(items);
  }, [s, onTool, onTest]);

  return (
    <>
      <LabStage
        quality={quality}
        camera={{ view, limits: LIMITS, goal, start, orbit }}
        salty={null}
        benchBottle={false}
        afterCamera={
          <Suspense fallback={null}>
            <BenchHands resting={!view.startsWith("close")} />
          </Suspense>
        }
        onDecline={onDecline}
        fpsRef={fpsRef}
        onReady={onReady}
      >
        {/* "Low" draws darker than the other levels, so it gets more light. */}
        {quality === "low" && <ambientLight intensity={1.3} />}
        <Panel shapeRef={shape} />
        <Playback onNear={setNear} />
        {/* A dark mat and card, so white powder and bubbles show. */}
        <mesh position={[AT.beaker.x, 0.002, AT.beaker.z]} receiveShadow>
          <boxGeometry args={[0.12, 0.004, 0.12]} />
          <meshStandardMaterial color="#26333f" roughness={0.95} />
        </mesh>
        <mesh position={[AT.beaker.x, 0.06, AT.beaker.z - 0.075]} rotation={[-0.12, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.12, 0.12, 0.002]} />
          <meshStandardMaterial color="#26333f" roughness={0.95} />
        </mesh>
        <Beakers quality={quality} />
        <Jar />
        <Water quality={quality} />
        <Rod />
        <FilterStand />
        <Squeeze
          id="acid"
          at={AT.acid}
          color="#b42318"
          stream="#e6f1dc"
          lines={[
            { text: "HCl", size: 150, weight: 800, color: "#8f1d1d" },
            { text: "hydrochloric", size: 60, weight: 700, color: "#8f1d1d" },
            { text: "acid", size: 60, weight: 700, color: "#8f1d1d" },
          ]}
        />
        <Squeeze
          id="carbonate"
          at={AT.carbonate}
          color="#1d4f91"
          stream="#d6ebf7"
          lines={[
            { text: "Na₂CO₃", size: 104, weight: 800, color: "#003260" },
            { text: "solution", size: 64, weight: 700, color: "#003260" },
          ]}
        />
        <Tester />
        <Burner />
        <Lighter />
        <Loop />
        <group position={AT.balance}>
          <Balance x={0} z={0} reading={read} boat={null} />
        </group>
        <Dish />
      </LabStage>
      {s.testing && (
        <button type="button" className="btn btn-small btn-plain absolute right-3 bottom-3 z-30" onClick={() => setWholeAt(whole ? null : step)} data-testid="whole-bench">
          {whole ? "Look closer" : "See the whole bench"}
        </button>
      )}
    </>
  );
}
