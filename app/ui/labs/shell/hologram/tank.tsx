"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { hands } from "./hands";
import { HOLO, beamMaterial, setLight, useMade } from "./light";

/** The faint edge of a tank of solution (or gas) in the light, from its middle. It lights up when something's held over the table. */
export function HologramTank({ r, tall }: { r: number; tall: number }) {
  const made = useMade(() => ({
    wall: new THREE.CylinderGeometry(r, r, tall, 72, 1, true),
    light: beamMaterial(
      "",
      `uniform vec3 uColor;\nuniform float uStrength;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
        float ends = smoothstep(0.03, 0.0, min(vUv.y, 1.0 - vUv.y));
        gl_FragColor = vec4(uColor * (rim * 0.3 + ends * 0.5) * (0.35 + uStrength) * uPower, 1.0);
        //finish
      }`,
      { uColor: { value: new THREE.Color(HOLO.light) }, uStrength: { value: 0 } },
      THREE.DoubleSide,
    ),
  }));
  const glow = useRef(0);
  useFrame((_, dt) => {
    const held = hands.held?.moved;
    hands.live.current = held ? (hands.over ? 1 : 0.5) : 0;
    glow.current += (hands.live.current - glow.current) * (1 - Math.exp(-Math.min(dt, 0.05) * 12));
    setLight(made.light, "uStrength", glow.current);
  });
  return <mesh geometry={made.wall} material={made.light} renderOrder={3} raycast={() => null} />;
}
