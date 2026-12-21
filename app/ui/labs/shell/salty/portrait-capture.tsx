"use client";

import { Environment } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { Mood } from "@/lib/labs/core/guide";
import { SALTY_LAYER } from "../stage/layers";
import { MainRender, Portrait } from "./portrait";
import { Salty, type PortraitPose } from "./salty";

// Development only (app/dev-salty): Salty's lab portrait, drawn the way the
// lab draws it, in the mood given by ?mood=, with or without goggles
// (?goggles=1). scripts/salty-portraits.mjs photographs the square.

const LIGHTING = ["/labs/room/lighting/room.webp", "/labs/room/lighting/room-gain.webp", "/labs/room/lighting/room.json"];
const MOODS: Mood[] = ["happy", "confident", "excited", "focused", "worried", "thinking"];

export function SaltyPortraitCapture() {
  const [mood, setMood] = useState<Mood>("happy");
  const [goggles, setGoggles] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const m = q.get("mood") as Mood | null;
    if (m && MOODS.includes(m)) setMood(m);
    setGoggles(q.get("goggles") === "1");
  }, []);
  const slot = useRef<HTMLDivElement>(null);
  const head = useRef<PortraitPose | null>(null);
  const voice = useRef(0);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#fff" }}>
      <Canvas
        style={{ position: "absolute", inset: 0 }}
        dpr={2}
        gl={{ alpha: false, antialias: true, preserveDrawingBuffer: true }}
        camera={{ fov: 32, near: 0.01, far: 30, position: [0, 3, 3] }}
        onCreated={({ gl, camera }) => {
          gl.toneMapping = THREE.AgXToneMapping;
          gl.toneMappingExposure = 0.95;
          camera.lookAt(0, 3, 0);
        }}
      >
        <Suspense fallback={null}>
          <Environment files={LIGHTING} environmentIntensity={0.62} />
          <directionalLight position={[-0.25, 2.4, 0.55]} intensity={1.15} ref={(l) => void l?.layers.enable(SALTY_LAYER)} />
          <Salty
            quality="high"
            furStyle="strands"
            mood={mood}
            gesture="rest"
            at="student"
            speaking
            lineKey={1}
            watch="student"
            voice={voice}
            targets={{}}
            headRef={head}
            goggles={goggles}
          />
          <Portrait slot={slot} head={head} />
          <MainRender />
        </Suspense>
      </Canvas>
      <div ref={slot} data-testid="salty-slot" style={{ position: "absolute", left: 40, top: 40, width: 192, height: 192 }} />
    </div>
  );
}
