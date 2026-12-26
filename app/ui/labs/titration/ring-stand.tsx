"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BASE_PLATE, ROD, TILE } from "./geometry";
import { useMaterial } from "../shell/stage/materials";
import { noiseTexture } from "../shell/stage/textures";
import { RoundedBox } from "../shell/stage/rounded-box";

export const CLAMP_Y = 0.62;

/** A knurled thumbscrew: threaded shaft and a ridged knob, pointing along +x. */
function Thumbscrew({ length = 0.016 }: { length?: number }) {
  const zinc = useMaterial("zinc");
  return (
    <group>
      <mesh position={[length / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={zinc} castShadow>
        <cylinderGeometry args={[0.0018, 0.0018, length, 12]} />
      </mesh>
      {/* 20 facets read as knurling at this size */}
      <mesh position={[length + 0.003, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={zinc} castShadow>
        <cylinderGeometry args={[0.0058, 0.0058, 0.007, 20]} />
      </mesh>
      <mesh position={[length + 0.0068, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={zinc}>
        <cylinderGeometry args={[0.0042, 0.0058, 0.0012, 20]} />
      </mesh>
    </group>
  );
}

export function RingStand() {
  const chrome = useMaterial("chrome");
  const vinyl = useMaterial("vinyl");
  const zinc = useMaterial("zinc");
  // Hammertone-painted cast iron, with a speckled finish.
  const castIron = useMemo(() => {
    const hammertone = noiseTexture(256, 140, 90, [3, 3]);
    return new THREE.MeshStandardMaterial({
      color: "#2e3a46",
      roughness: 0.55,
      metalness: 0.45,
      roughnessMap: hammertone,
      bumpMap: hammertone,
      bumpScale: 0.4,
    });
  }, []);
  useEffect(
    () => () => {
      castIron.roughnessMap?.dispose();
      castIron.dispose();
    },
    [castIron],
  );

  // Beveled cast base.
  const base = useMemo(() => {
    const { w, d } = BASE_PLATE;
    const r = 0.012;
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -d / 2);
    s.lineTo(w / 2 - r, -d / 2);
    s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    s.lineTo(w / 2, d / 2 - r);
    s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    s.lineTo(-w / 2 + r, d / 2);
    s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    s.lineTo(-w / 2, -d / 2 + r);
    s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: BASE_PLATE.h - 0.004,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.003,
      bevelSegments: 3,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.002, 0);
    return g;
  }, []);
  useEffect(() => () => base.dispose(), [base]);

  const arm = useRef<THREE.Group>(null);
  useEffect(() => {
    arm.current?.lookAt(0, CLAMP_Y, 0);
  }, []);
  const reach = Math.hypot(ROD.x, ROD.z);

  return (
    <group>
      {/* Base, feet, and the threaded boss the rod screws into */}
      <mesh geometry={base} material={castIron} position={[BASE_PLATE.x, 0, BASE_PLATE.z]} castShadow receiveShadow />
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[BASE_PLATE.x + sx * (BASE_PLATE.w / 2 - 0.012), 0.0008, BASE_PLATE.z + sz * (BASE_PLATE.d / 2 - 0.012)]}>
          <cylinderGeometry args={[0.006, 0.006, 0.0016, 16]} />
          <meshStandardMaterial color="#111" roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[ROD.x, BASE_PLATE.h + 0.006, ROD.z]} material={castIron} castShadow>
        <cylinderGeometry args={[0.012, 0.014, 0.012, 24]} />
      </mesh>
      <mesh position={[ROD.x, BASE_PLATE.h + 0.014, ROD.z]} material={zinc}>
        <cylinderGeometry args={[0.0085, 0.0085, 0.004, 6]} />
      </mesh>
      {/* Rod with a rounded end cap */}
      <mesh position={[ROD.x, BASE_PLATE.h + ROD.h / 2, ROD.z]} material={chrome} castShadow>
        <cylinderGeometry args={[ROD.r, ROD.r, ROD.h, 32]} />
      </mesh>
      <mesh position={[ROD.x, BASE_PLATE.h + ROD.h, ROD.z]} material={chrome}>
        <sphereGeometry args={[ROD.r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {/* White tile */}
      <RoundedBox args={[TILE.size, TILE.h, TILE.size]} radius={0.0015} smoothness={3} position={[0, BASE_PLATE.h + TILE.h / 2, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#f7f7f5" roughness={0.16} clearcoat={0.8} />
      </RoundedBox>

      {/* Boss head (clamp holder) on the rod */}
      <group position={[ROD.x, CLAMP_Y, ROD.z]}>
        <RoundedBox args={[0.028, 0.034, 0.024]} radius={0.003} smoothness={3} material={castIron} castShadow />
        {/* Screw that grips the rod (points away from the burette) */}
        <group position={[0.012, 0.008, 0]}>
          <Thumbscrew length={0.012} />
        </group>
      </group>

      {/* Extension clamp: rod from the boss head to vinyl-coated jaws around the burette */}
      <group ref={arm} position={[ROD.x, CLAMP_Y - 0.008, ROD.z]}>
        <mesh position={[0, 0, reach / 2 - 0.004]} rotation={[Math.PI / 2, 0, 0]} material={chrome} castShadow>
          <cylinderGeometry args={[0.004, 0.004, reach - 0.03, 20]} />
        </mesh>
        {/* Screw that grips the clamp rod (top of the boss head) */}
        <group position={[0, 0.019, 0]} rotation={[0, 0, Math.PI / 2]}>
          <Thumbscrew length={0.008} />
        </group>
        {/* Jaw block */}
        <RoundedBox args={[0.016, 0.014, 0.012]} radius={0.002} position={[0, 0, reach - 0.022]} material={zinc} castShadow />
        {/* Two curved fingers (vinyl-coated) hugging the burette */}
        {[1, -1].map((side) => (
          <mesh
            key={side}
            position={[0, 0.004 * side, reach]}
            rotation={[Math.PI / 2, 0, side > 0 ? -Math.PI / 2 + 0.35 : Math.PI / 2 - 0.35]}
            material={vinyl}
            castShadow
          >
            <torusGeometry args={[0.0092, 0.0022, 10, 32, Math.PI * 1.05]} />
          </mesh>
        ))}
        {/* Wing screw that tightens the fingers */}
        <group position={[-0.011, 0, reach - 0.016]}>
          <mesh rotation={[0, 0, Math.PI / 2]} material={zinc}>
            <cylinderGeometry args={[0.0016, 0.0016, 0.026, 10]} />
          </mesh>
          <mesh position={[-0.014, 0, 0]} material={zinc} castShadow>
            <boxGeometry args={[0.003, 0.016, 0.004]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
