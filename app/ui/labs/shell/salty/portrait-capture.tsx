"use client";

import { Environment } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense, useEffect, useRef } from "react";
import * as THREE from "three";
import type { Mood } from "@/lib/labs/core/guide";
import { SALTY_LAYER } from "../stage/layers";
import { MainRender, Portrait } from "./portrait";
import { Salty, type HeldPose, type PortraitPose } from "./salty";

// Development only (app/dev-salty): Salty's lab portrait, drawn the way the
// lab draws it, in the mood given by ?mood=, with or without goggles
// (?goggles=1), passed in by the page. scripts/salty-portraits.mjs photographs
// the square three times from one held pose (window.holdSalty): as he is, eyes
// shut, and mid-word, so practice can make him blink and talk.

const LIGHTING = ["/labs/room/lighting/room.webp", "/labs/room/lighting/room-gain.webp", "/labs/room/lighting/room.json"];
const MOODS: Mood[] = ["happy", "confident", "excited", "focused", "worried", "thinking"];

export function SaltyPortraitCapture(props: { mood?: string; goggles: boolean }) {
  const mood: Mood = MOODS.includes(props.mood as Mood) ? (props.mood as Mood) : "happy";
  const goggles = props.goggles;
  const slot = useRef<HTMLDivElement>(null);
  const head = useRef<PortraitPose | null>(null);
  const voice = useRef(0);
  const held = useRef<HeldPose | null>(null);
  useEffect(() => {
    const w = window as typeof window & { holdSalty?: (pose: HeldPose | null) => void };
    w.holdSalty = (pose) => void (held.current = pose);
    return () => void delete w.holdSalty;
  }, []);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#fff" }}>
      <Canvas
        style={{ position: "absolute", inset: 0 }}
        dpr={1}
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
            held={held}
          />
          <Portrait slot={slot} head={head} />
          <MainRender />
        </Suspense>
      </Canvas>
      <div ref={slot} data-testid="salty-slot" style={{ position: "absolute", left: 40, top: 40, width: 480, height: 480 }} />
    </div>
  );
}
