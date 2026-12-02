"use client";

import { RoundedBox, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { useGlass, useMaterial } from "./materials";
import { isRich, type Quality } from "./quality";
import {
  ceilingTileTexture,
  clockFaceTexture,
  labelTexture,
  periodicTableTexture,
  posterTexture,
  safetySignTexture,
  windowViewTexture,
} from "./textures";

// A bright, modern teaching lab. The titration happens on a free-standing
// island (bench top y = 0, front edge z = 0.35). Behind it: a window wall
// with a sink counter. Left wall: fume hood. Right wall: glass-door
// cabinet and a poster. Palette: whites and cool light grays, royal-blue
// edge bands, sky-blue ceiling accents.

export const ROOM = { x0: -4.5, x1: 4.5, z0: -3.2, z1: 3.2, floor: -0.9, ceiling: 2.1 };
export const ISLAND = { x0: -1.3, x1: 1.5, z0: -0.45, z1: 0.35 };
const TOP_T = 0.03;
const BACK_COUNTER = { x0: -3.4, x1: 3.4, z0: ROOM.z0, z1: ROOM.z0 + 0.72 };
// Softer than pure white so the room isn't glaring.
const COLORS = {
  top: "#cfd6de",
  edge: "#21468f",
  cabinet: "#e4e8ec",
  wall: "#dde2e7",
  sky: "#5aaed6",
};

const v2 = (pts: [number, number][]) => pts.map(([x, y]) => new THREE.Vector2(x, y));

// Area lights (the window glow) need their lookup tables once.
let areaLightsReady = false;
function useAreaLights() {
  if (!areaLightsReady) {
    RectAreaLightUniformsLib.init();
    areaLightsReady = true;
  }
}

// CC0 material scans from Poly Haven (public/labs/titration/CREDITS.md).
const TEX = "/labs/titration/textures";
// 2K maps for the large, close surfaces on richer graphics; 1K otherwise.
const pbr = (res: "1k" | "2k") => ({
  wall: { normalMap: `${TEX}/plastered_wall_04_nor_${res}.jpg`, roughnessMap: `${TEX}/plastered_wall_04_rough_1k.jpg` },
  floor: { map: `${TEX}/interior_tiles_diff_${res}.jpg`, normalMap: `${TEX}/interior_tiles_nor_${res}.jpg`, roughnessMap: `${TEX}/interior_tiles_rough_${res}.jpg` },
  // Only the surface detail of the counter scan (its color is too dark): a light quartz-composite top.
  top: { normalMap: `${TEX}/concrete_floor_01_nor_1k.jpg`, roughnessMap: `${TEX}/concrete_floor_01_rough_1k.jpg` },
});

function tile<T extends Record<string, THREE.Texture>>(maps: T, repeat: [number, number]): T {
  for (const [key, tex] of Object.entries(maps)) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...repeat);
    tex.anisotropy = 8;
    tex.colorSpace = key === "map" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
  }
  return maps;
}

function useSurfaceMaterials(res: "1k" | "2k") {
  const paths = pbr(res);
  const wallMaps = useTexture(paths.wall);
  const topMaps = useTexture(paths.top);
  return useMemo(() => {
    tile(wallMaps, [3, 1.6]);
    // A tighter repeat on the counter: finer grain up close.
    tile(topMaps, [7, 2.5]);
    // Cabinets: the plaster detail at a much finer scale reads as the
    // orange-peel finish of laminate; separate copies keep their own repeat.
    const cab = tile({ normalMap: wallMaps.normalMap.clone(), roughnessMap: wallMaps.roughnessMap.clone() }, [6, 6]);
    return {
      // Quartz-composite top: the scan's relief, and its roughness map as fine speckle.
      top: new THREE.MeshPhysicalMaterial({
        color: COLORS.top,
        roughness: 0.55,
        roughnessMap: topMaps.roughnessMap,
        normalMap: topMaps.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        aoMap: topMaps.roughnessMap,
        aoMapIntensity: 0.45,
        clearcoat: 0.3,
        clearcoatRoughness: 0.35,
      }),
      edge: new THREE.MeshStandardMaterial({ color: COLORS.edge, roughness: 0.4 }),
      cabinet: new THREE.MeshStandardMaterial({
        color: COLORS.cabinet,
        roughness: 0.62,
        roughnessMap: cab.roughnessMap,
        normalMap: cab.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
      }),
      carcass: new THREE.MeshStandardMaterial({ color: "#dfe4e9", roughness: 0.7 }),
      kick: new THREE.MeshStandardMaterial({ color: "#2a3340", roughness: 0.7 }),
      // Only the plaster's surface detail: its scanned color is a dark warm gray.
      wall: new THREE.MeshStandardMaterial({
        color: COLORS.wall,
        normalMap: wallMaps.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: wallMaps.roughnessMap,
        roughness: 1,
      }),
    };
  }, [wallMaps, topMaps]);
}
type Surfaces = ReturnType<typeof useSurfaceMaterials>;

export function Room({ quality }: { quality: Quality }) {
  const res = isRich(quality) ? "2k" : "1k";
  const m = useSurfaceMaterials(res);
  const floorMaps = useTexture(pbr(res).floor);
  const ceiling = useMemo(() => {
    const tex = ceilingTileTexture();
    tex.repeat.set((ROOM.x1 - ROOM.x0) / 1.2, (ROOM.z1 - ROOM.z0) / 1.2);
    return tex;
  }, []);
  useEffect(() => () => ceiling.dispose(), [ceiling]);
  useMemo(() => tile(floorMaps, [(ROOM.x1 - ROOM.x0) / 2.2, (ROOM.z1 - ROOM.z0) / 2.2]), [floorMaps]);
  const roomCx = (ROOM.x0 + ROOM.x1) / 2;
  const roomCz = (ROOM.z0 + ROOM.z1) / 2;
  const roomW = ROOM.x1 - ROOM.x0;
  const roomD = ROOM.z1 - ROOM.z0;
  const roomH = ROOM.ceiling - ROOM.floor;
  const wallY = (ROOM.floor + ROOM.ceiling) / 2;

  return (
    <group>
      {/* Polished floor */}
      <mesh position={[roomCx, ROOM.floor, roomCz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[roomW, roomD]} />
        <meshPhysicalMaterial
          map={floorMaps.map}
          normalMap={floorMaps.normalMap}
          roughnessMap={floorMaps.roughnessMap}
          color="#c4cad1"
          roughness={0.85}
          clearcoat={0.35}
          clearcoatRoughness={0.3}
        />
      </mesh>
      {/* Ceiling with light panels and sky-blue accents */}
      <mesh position={[roomCx, ROOM.ceiling, roomCz]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[roomW, roomD]} />
        <meshStandardMaterial map={ceiling} bumpMap={ceiling} bumpScale={0.3} roughness={0.95} />
      </mesh>
      {[-2.4, 0, 2.4].flatMap((x) =>
        [-1.8, 0.2, 2.1].map((z) => (
          <mesh key={`${x},${z}`} position={[x, ROOM.ceiling - 0.005, z]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.2, 0.6]} />
            <meshStandardMaterial
              color={(x + z) % 2 === 0 ? COLORS.sky : "#ffffff"}
              emissive={(x + z) % 2 === 0 ? COLORS.sky : "#ffffff"}
              emissiveIntensity={(x + z) % 2 === 0 ? 0.35 : 0.85}
              toneMapped={false}
            />
          </mesh>
        )),
      )}
      {/* Side and front walls */}
      <mesh position={[ROOM.x0, wallY, roomCz]} rotation={[0, Math.PI / 2, 0]} material={m.wall} receiveShadow>
        <planeGeometry args={[roomD, roomH]} />
      </mesh>
      <mesh position={[ROOM.x1, wallY, roomCz]} rotation={[0, -Math.PI / 2, 0]} material={m.wall} receiveShadow>
        <planeGeometry args={[roomD, roomH]} />
      </mesh>
      <mesh position={[roomCx, wallY, ROOM.z1]} rotation={[0, Math.PI, 0]} material={m.wall}>
        <planeGeometry args={[roomW, roomH]} />
      </mesh>
      <WindowWall wall={m.wall} />
      {/* Sky-blue accent stripe around the room */}
      <mesh position={[ROOM.x0 + 0.002, 1.25, roomCz]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[roomD, 0.05]} />
        <meshStandardMaterial color={COLORS.sky} roughness={0.5} />
      </mesh>
      <mesh position={[ROOM.x1 - 0.002, 1.25, roomCz]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[roomD, 0.05]} />
        <meshStandardMaterial color={COLORS.sky} roughness={0.5} />
      </mesh>

      <Baseboards />
      <WallDetails />
      <Island m={m} quality={quality} />
      <BackCounter m={m} />
      <group position={[ROOM.x0, 0, -0.6]} rotation={[0, Math.PI / 2, 0]}>
        <FumeHood quality={quality} />
      </group>
      <GlassCabinet />
      <Poster />
      <BenchBottles quality={quality} />
    </group>
  );
}

// ---------------------------------------------------------------- shell

function WindowWall({ wall }: { wall: THREE.Material }) {
  useAreaLights();
  const view = useMemo(() => windowViewTexture(), []);
  const steel = useMaterial("brushedSteel");
  useEffect(() => () => view.dispose(), [view]);
  const z = ROOM.z0;
  const sill = 0.35;
  const head = 1.9;
  const panes = 6;
  const x0 = -3.6;
  const x1 = 3.6;
  const paneW = (x1 - x0) / panes;
  return (
    <group>
      {/* Wall above and below the window band, and the ends */}
      <mesh position={[0, (ROOM.floor + sill) / 2, z]} material={wall}>
        <planeGeometry args={[ROOM.x1 - ROOM.x0, sill - ROOM.floor]} />
      </mesh>
      <mesh position={[0, (head + ROOM.ceiling) / 2, z]} material={wall}>
        <planeGeometry args={[ROOM.x1 - ROOM.x0, ROOM.ceiling - head]} />
      </mesh>
      {[(ROOM.x0 + x0) / 2, (x1 + ROOM.x1) / 2].map((x) => (
        <mesh key={x} position={[x, (sill + head) / 2, z]} material={wall}>
          <planeGeometry args={[x0 - ROOM.x0, head - sill]} />
        </mesh>
      ))}
      {/* Daylight outside */}
      <mesh position={[0, (sill + head) / 2, z - 0.25]}>
        <planeGeometry args={[x1 - x0 + 0.6, head - sill + 0.4]} />
        <meshBasicMaterial map={view} color="#c9d1d8" />
      </mesh>
      {/* Mullions and frame */}
      {Array.from({ length: panes + 1 }, (_, i) => (
        <mesh key={i} position={[x0 + i * paneW, (sill + head) / 2, z + 0.02]} material={steel}>
          <boxGeometry args={[0.05, head - sill, 0.06]} />
        </mesh>
      ))}
      {/* Rails set a few mm behind the mullions' faces, so where they cross
          the surfaces never coincide (coincident faces flicker). */}
      {[sill, head, (sill + head) / 2 + 0.25].map((y) => (
        <mesh key={y} position={[0, y, z + 0.016]} material={steel}>
          <boxGeometry args={[x1 - x0 + 0.04, 0.05, 0.06]} />
        </mesh>
      ))}
      {/* A soft window light so the room feels daylit */}
      <rectAreaLight position={[0, (sill + head) / 2, z + 0.1]} width={x1 - x0} height={head - sill} intensity={1.1} color="#eaf4ff" />
    </group>
  );
}

// ---------------------------------------------------------------- benches

/** Cabinet run under a counter; `facing` is +1 (front faces +z) or −1. */
function Cabinets({ x0, x1, z, facing, m }: { x0: number; x1: number; z: number; facing: 1 | -1; m: Surfaces }) {
  const steel = useMaterial("brushedSteel");
  const modules: { x: number; w: number }[] = [];
  for (let x = x0; x < x1 - 0.01; x += 0.6) {
    const w = Math.min(0.6, x1 - x);
    modules.push({ x: x + w / 2, w });
  }
  return (
    <group>
      {modules.map((mod, i) => (
        <group key={i} position={[mod.x, 0, z]} rotation={[0, facing > 0 ? 0 : Math.PI, 0]}>
          <RoundedBox args={[mod.w - 0.008, 0.14, 0.02]} radius={0.004} position={[0, -TOP_T - 0.08, 0]} material={m.cabinet} />
          <mesh position={[0, -TOP_T - 0.08, 0.016]} material={steel} castShadow>
            <boxGeometry args={[0.16, 0.01, 0.01]} />
          </mesh>
          {[-1, 1].map((side) => (
            <group key={side}>
              <RoundedBox args={[mod.w / 2 - 0.006, 0.6, 0.02]} radius={0.004} position={[(side * mod.w) / 4, -TOP_T - 0.47, 0]} material={m.cabinet} />
              <mesh position={[side * 0.035, -TOP_T - 0.25, 0.016]} material={steel} castShadow>
                <boxGeometry args={[0.01, 0.12, 0.01]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** A counter top (with optional sink openings), blue edge band, carcass and toe kick. */
function Counter({
  x0,
  x1,
  z0,
  z1,
  m,
  sinks = [],
  island = false,
}: {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  m: Surfaces;
  sinks?: { x0: number; x1: number; z0: number; z1: number }[];
  island?: boolean;
}) {
  const box = (bx0: number, bx1: number, bz0: number, bz1: number, key: string) => (
    <mesh key={key} position={[(bx0 + bx1) / 2, -TOP_T / 2, (bz0 + bz1) / 2]} material={m.top} castShadow receiveShadow>
      <boxGeometry args={[bx1 - bx0, TOP_T, bz1 - bz0]} />
    </mesh>
  );
  // Top split around the sinks (sorted by x).
  const pieces = [];
  let cursor = x0;
  sinks.forEach((s, i) => {
    pieces.push(box(cursor, s.x0, z0, z1, `l${i}`));
    pieces.push(box(s.x0, s.x1, z0, s.z0, `b${i}`));
    pieces.push(box(s.x0, s.x1, s.z1, z1, `f${i}`));
    cursor = s.x1;
  });
  pieces.push(box(cursor, x1, z0, z1, "end"));
  const band = 0.034;
  return (
    <group>
      {pieces}
      {/* Royal-blue edge band */}
      <mesh position={[(x0 + x1) / 2, -TOP_T / 2, z1 + 0.002]} material={m.edge}>
        <boxGeometry args={[x1 - x0 + 0.004, band, 0.004]} />
      </mesh>
      {island && (
        <>
          <mesh position={[(x0 + x1) / 2, -TOP_T / 2, z0 - 0.002]} material={m.edge}>
            <boxGeometry args={[x1 - x0 + 0.004, band, 0.004]} />
          </mesh>
          {[x0 - 0.002, x1 + 0.002].map((x) => (
            <mesh key={x} position={[x, -TOP_T / 2, (z0 + z1) / 2]} material={m.edge}>
              <boxGeometry args={[0.004, band, z1 - z0 + 0.008]} />
            </mesh>
          ))}
        </>
      )}
      {/* Carcass and toe kick */}
      <mesh position={[(x0 + x1) / 2, (ROOM.floor - TOP_T) / 2, (z0 + z1) / 2]} material={m.carcass}>
        <boxGeometry args={[x1 - x0 - 0.02, -ROOM.floor - TOP_T, z1 - z0 - 0.07]} />
      </mesh>
      <mesh position={[(x0 + x1) / 2, ROOM.floor + 0.05, (z0 + z1) / 2]} material={m.kick}>
        <boxGeometry args={[x1 - x0 - 0.06, 0.1, z1 - z0 - 0.1]} />
      </mesh>
      <Cabinets x0={x0} x1={x1} z={z1 - 0.025} facing={1} m={m} />
      {island && <Cabinets x0={x0} x1={x1} z={z0 + 0.025} facing={-1} m={m} />}
    </group>
  );
}

function Island({ m, quality }: { m: Surfaces; quality: Quality }) {
  return (
    <group>
      <Counter {...ISLAND} m={m} island />
      <ServiceSpine />
      <OverheadRack quality={quality} />
    </group>
  );
}

/** Reagent rack over the back edge of the island, with colored solutions. */
function OverheadRack({ quality }: { quality: Quality }) {
  const steel = useMaterial("brushedSteel");
  const glass = useGlass(quality, 0.008);
  const z = ISLAND.z0 + 0.08;
  const y = 1.02;
  const flasks: { x: number; color: string; kind: "erlenmeyer" | "round" | "bottle" }[] = [
    { x: -1.0, color: "#2f9be0", kind: "erlenmeyer" },
    { x: -0.82, color: "#4cc38a", kind: "round" },
    { x: -0.62, color: "#2f9be0", kind: "bottle" },
    { x: 0.52, color: "#7c6ee6", kind: "round" },
    { x: 0.98, color: "#2fb6c9", kind: "erlenmeyer" },
    { x: 1.2, color: "#4cc38a", kind: "bottle" },
  ];
  return (
    <group>
      {[ISLAND.x0 + 0.06, ISLAND.x1 - 0.06].map((x) => (
        <mesh key={x} position={[x, y / 2, z]} material={steel} castShadow>
          <boxGeometry args={[0.03, y, 0.03]} />
        </mesh>
      ))}
      <mesh position={[(ISLAND.x0 + ISLAND.x1) / 2, y - 0.012, z]} material={steel}>
        <boxGeometry args={[ISLAND.x1 - ISLAND.x0 - 0.08, 0.02, 0.025]} />
      </mesh>
      <mesh position={[(ISLAND.x0 + ISLAND.x1) / 2, y, z]} material={glass}>
        <boxGeometry args={[ISLAND.x1 - ISLAND.x0 - 0.1, 0.008, 0.2]} />
      </mesh>
      {flasks.map((f) => (
        <RackGlass key={f.x} x={f.x} y={y + 0.004} z={z} color={f.color} kind={f.kind} quality={quality} />
      ))}
    </group>
  );
}

function RackGlass({ x, y, z, color, kind, quality }: { x: number; y: number; z: number; color: string; kind: "erlenmeyer" | "round" | "bottle"; quality: Quality }) {
  const glass = useGlass(quality, 0.003);
  const outer = useMemo<[number, number][]>(() => {
    if (kind === "erlenmeyer")
      return [[0, 0], [0.045, 0], [0.047, 0.006], [0.016, 0.1], [0.016, 0.13], [0.019, 0.133]];
    if (kind === "round")
      return Array.from({ length: 14 }, (_, i) => {
        const a = -Math.PI / 2 + (i / 13) * Math.PI * 0.82;
        return [Math.max(0.0001, 0.05 * Math.cos(a)), 0.05 + 0.05 * Math.sin(a)] as [number, number];
      }).concat([[0.014, 0.12], [0.017, 0.123]]);
    return [[0, 0], [0.032, 0], [0.034, 0.004], [0.034, 0.1], [0.016, 0.12], [0.016, 0.14]];
  }, [kind]);
  const liquidTop = kind === "round" ? 0.045 : 0.035;
  const liquid = useMemo(() => {
    const r = kind === "erlenmeyer" ? 0.042 : kind === "round" ? 0.047 : 0.031;
    const rTop = kind === "erlenmeyer" ? 0.034 : r;
    return v2([[0, 0.003], [r, 0.003], [rTop, liquidTop], [0, liquidTop]]);
  }, [kind, liquidTop]);
  return (
    <group position={[x, y, z]}>
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 32]} />
        <meshPhysicalMaterial color={color} transparent opacity={0.75} roughness={0.05} clearcoat={1} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[v2(outer), 40]} />
      </mesh>
    </group>
  );
}

function BackCounter({ m }: { m: Surfaces }) {
  const sinks = [-1.4, 1.4].map((cx) => ({ x0: cx - 0.26, x1: cx + 0.26, z0: BACK_COUNTER.z0 + 0.18, z1: BACK_COUNTER.z1 - 0.12 }));
  return (
    <group>
      <Counter {...BACK_COUNTER} m={m} sinks={sinks} />
      {sinks.map((s) => (
        <SinkBasin key={s.x0} {...s} />
      ))}
      {/* Rows of wall shelves at the window ends */}
      {[-3.95, 3.95].map((x) => (
        <WallShelf key={x} x={x} />
      ))}
    </group>
  );
}

function SinkBasin({ x0, x1, z0, z1 }: { x0: number; x1: number; z0: number; z1: number }) {
  const chrome = useMaterial("chrome");
  const basin = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c9d0d7", roughness: 0.3, metalness: 0.6 }), []);
  const depth = 0.22;
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const floorY = -TOP_T - depth;
  const gooseneck = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx, 0.0, z0 - 0.08),
      new THREE.Vector3(cx, 0.24, z0 - 0.08),
      new THREE.Vector3(cx, 0.35, z0 - 0.05),
      new THREE.Vector3(cx, 0.38, z0 + 0.03),
      new THREE.Vector3(cx, 0.34, z0 + 0.12),
      new THREE.Vector3(cx, 0.24, z0 + 0.15),
    ]);
    return new THREE.TubeGeometry(curve, 64, 0.011, 20, false);
  }, [cx, z0]);
  useEffect(() => () => gooseneck.dispose(), [gooseneck]);
  return (
    <group>
      <mesh position={[cx, floorY, cz]} material={basin} receiveShadow>
        <boxGeometry args={[w, 0.01, d]} />
      </mesh>
      {[z0, z1].map((z) => (
        <mesh key={z} position={[cx, floorY / 2 - TOP_T / 2, z]} material={basin}>
          <boxGeometry args={[w, depth, 0.01]} />
        </mesh>
      ))}
      {[x0, x1].map((x) => (
        <mesh key={x} position={[x, floorY / 2 - TOP_T / 2, cz]} material={basin}>
          <boxGeometry args={[0.01, depth, d]} />
        </mesh>
      ))}
      <mesh geometry={gooseneck} material={chrome} castShadow />
      <mesh position={[cx, 0.006, z0 - 0.08]} material={chrome}>
        <cylinderGeometry args={[0.022, 0.026, 0.012, 32]} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[cx + side * 0.11, 0, z0 - 0.08]}>
          <mesh position={[0, 0.03, 0]} material={chrome}>
            <cylinderGeometry args={[0.016, 0.02, 0.06, 24]} />
          </mesh>
          <RoundedBox args={[0.012, 0.012, 0.13]} radius={0.004} position={[0, 0.07, 0.055]} rotation={[0.12, 0, 0]} material={chrome} castShadow />
        </group>
      ))}
    </group>
  );
}

const SHELF_BOTTLES: { label: [string, string]; amber: boolean; h: number }[] = [
  { label: ["Sodium chloride", "NaCl"], amber: false, h: 0.13 },
  { label: ["Potassium", "hydrogen phthalate"], amber: false, h: 0.11 },
  { label: ["Hydrochloric acid", "1.0 M"], amber: false, h: 0.15 },
  { label: ["Ethanol", "95%"], amber: true, h: 0.15 },
  { label: ["Copper(II) sulfate", "CuSO₄"], amber: false, h: 0.11 },
  { label: ["Silver nitrate", "0.1 M"], amber: true, h: 0.13 },
];

function WallShelf({ x }: { x: number }) {
  const z = ROOM.z0 + 0.09;
  return (
    <group>
      {[0.45, 0.8, 1.15].map((y, row) => (
        <group key={y}>
          <RoundedBox args={[0.9, 0.02, 0.16]} radius={0.004} position={[x, y, z]} castShadow receiveShadow>
            <meshStandardMaterial color="#f7f8fa" roughness={0.6} />
          </RoundedBox>
          {[0, 1, 2].map((i) => {
            const b = SHELF_BOTTLES[(row * 3 + i + (x > 0 ? 2 : 0)) % SHELF_BOTTLES.length];
            return <ShelfBottle key={i} x={x - 0.28 + i * 0.28} y={y + 0.01} z={z} {...b} />;
          })}
        </group>
      ))}
    </group>
  );
}

/** Reagent bottle profile (radius, height) scaled to height h. */
function bottleProfile(h: number, r: number): [number, number][] {
  return [
    [0, 0],
    [r - 0.003, 0],
    [r, 0.004],
    [r, h * 0.74],
    [r * 0.82, h * 0.84],
    [r * 0.42, h * 0.92],
    [r * 0.42, h],
    [0, h],
  ];
}

function ShelfBottle({ x, y, z, label, amber, h }: { x: number; y: number; z: number; label: [string, string]; amber: boolean; h: number }) {
  const r = 0.032;
  const profile = useMemo(() => v2(bottleProfile(h, r)), [h]);
  const tex = useMemo(
    () => labelTexture([{ text: label[0], size: 46 }, { text: label[1], size: 46, weight: 700 }], { width: 512, height: 220, border: "#1f4fa8" }),
    [label],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[x, y, z]}>
      <mesh castShadow>
        <latheGeometry args={[profile, 32]} />
        <meshPhysicalMaterial color={amber ? "#7a3d12" : "#dbe6ea"} transparent opacity={amber ? 0.78 : 0.35} roughness={0.05} clearcoat={1} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, h + 0.008, 0]} castShadow>
        <cylinderGeometry args={[r * 0.5, r * 0.5, 0.018, 24]} />
        <meshStandardMaterial color={amber ? "#1d1d1d" : "#1f4fa8"} roughness={0.5} />
      </mesh>
      <mesh position={[0, h * 0.4, 0]}>
        <cylinderGeometry args={[r + 0.0006, r + 0.0006, h * 0.36, 32, 1, true, -0.85, 1.7]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- right wall: glass cabinet and poster

function GlassCabinet() {
  const steel = useMaterial("brushedSteel");
  const x = ROOM.x1 - 0.2;
  const z = -1.2;
  const w = 1.6;
  const h = 1.9;
  const y0 = ROOM.floor + 0.1;
  return (
    <group position={[x, 0, z]} rotation={[0, -Math.PI / 2, 0]}>
      <RoundedBox args={[w, h, 0.38]} radius={0.01} position={[0, y0 + h / 2, -0.01]} castShadow receiveShadow>
        <meshStandardMaterial color="#f5f7f9" roughness={0.5} />
      </RoundedBox>
      {[0.55, 1.0, 1.45].map((y) => (
        <group key={y}>
          <mesh position={[0, y0 + y, 0.17]}>
            <boxGeometry args={[w - 0.06, 0.015, 0.02]} />
            <meshStandardMaterial color="#e6eaee" roughness={0.6} />
          </mesh>
          {Array.from({ length: 5 }, (_, i) => (
            <ShelfBottle key={i} x={-0.6 + i * 0.3} y={y0 + y + 0.008} z={0.12} {...SHELF_BOTTLES[(i + Math.round(y * 10)) % SHELF_BOTTLES.length]} />
          ))}
        </group>
      ))}
      {/* Glass doors */}
      {[-1, 1].map((side) => (
        <group key={side} position={[(side * w) / 4, y0 + h / 2 + 0.05, 0.19]}>
          <mesh>
            <boxGeometry args={[w / 2 - 0.03, h - 0.25, 0.006]} />
            <meshPhysicalMaterial color="#e8f1f6" transparent opacity={0.18} roughness={0.03} clearcoat={1} />
          </mesh>
          <mesh position={[-side * (w / 4 - 0.06), 0, 0.012]} material={steel}>
            <boxGeometry args={[0.012, 0.18, 0.012]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Poster() {
  const tex = useMemo(() => posterTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[ROOM.x1 - 0.005, 1.1, 1.1]} rotation={[0, -Math.PI / 2, 0]}>
      <mesh>
        <planeGeometry args={[0.9, 1.2]} />
        <meshStandardMaterial map={tex} roughness={0.6} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- left wall: fume hood (local: back at z=0, facing +z)

function FumeHood({ quality }: { quality: Quality }) {
  const glass = useGlass(quality, 0.006);
  const steel = useMaterial("brushedSteel");
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: "#f2f4f5", roughness: 0.45 }), []);
  const inner = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e3e7ea", roughness: 0.6 }), []);
  const sticker = useMemo(
    () => labelTexture([{ text: "▲ MAX SASH", size: 60, weight: 800 }, { text: "HEIGHT", size: 60, weight: 800 }], { width: 400, height: 240, background: "#f5c518" }),
    [],
  );
  useEffect(() => () => sticker.dispose(), [sticker]);
  const w = 1.5;
  const depth = 0.75;
  const cz = depth / 2;
  const sashBottom = 0.46;
  return (
    <group>
      {/* Base cabinet and work top */}
      <mesh position={[0, (ROOM.floor + 0) / 2, cz]}>
        <boxGeometry args={[w, -ROOM.floor, depth]} />
        <meshStandardMaterial color="#f5f7f9" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.01, cz]}>
        <boxGeometry args={[w, 0.02, depth]} />
        <meshStandardMaterial color="#1b2430" roughness={0.45} />
      </mesh>
      {[-w / 2 + 0.04, w / 2 - 0.04].map((x) => (
        <RoundedBox key={x} args={[0.08, 1.56, depth]} radius={0.01} position={[x, 0.78, cz]} material={body} castShadow />
      ))}
      <RoundedBox args={[w, 0.3, depth]} radius={0.01} position={[0, 1.45, cz]} material={body} castShadow />
      <mesh position={[0, 1.6 + 0.2, cz - 0.1]}>
        <boxGeometry args={[0.3, 0.4, 0.3]} />
        <meshStandardMaterial color="#e9ecee" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.295, cz]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w - 0.2, depth - 0.2]} />
        <meshStandardMaterial color="#ffffff" emissive="#fff6e8" emissiveIntensity={0.9} />
      </mesh>
      <mesh position={[0, 0.65, 0.03]} material={inner}>
        <planeGeometry args={[w - 0.16, 1.3]} />
      </mesh>
      {[0.12, 0.62, 1.12].map((y) => (
        <mesh key={y} position={[0, y, 0.032]}>
          <planeGeometry args={[w - 0.3, 0.02]} />
          <meshStandardMaterial color="#5b6168" roughness={0.8} />
        </mesh>
      ))}
      <group position={[0, 0, depth - 0.03]}>
        <mesh position={[0, sashBottom + 0.02, 0]} material={steel} castShadow>
          <boxGeometry args={[w - 0.16, 0.04, 0.03]} />
        </mesh>
        <mesh position={[0, 1.28, 0]} material={steel}>
          <boxGeometry args={[w - 0.16, 0.03, 0.03]} />
        </mesh>
        <mesh position={[0, (sashBottom + 1.28) / 2 + 0.02, 0]} material={glass}>
          <boxGeometry args={[w - 0.18, 1.28 - sashBottom - 0.04, 0.006]} />
        </mesh>
        <mesh position={[0, sashBottom + 0.005, 0.03]} rotation={[0, 0, Math.PI / 2]} material={steel} castShadow>
          <cylinderGeometry args={[0.012, 0.012, w - 0.4, 20]} />
        </mesh>
      </group>
      <mesh position={[0, 0.036, depth + 0.01]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.55]} material={steel}>
        <cylinderGeometry args={[0.022, 0.022, w - 0.16, 24]} />
      </mesh>
      <mesh position={[-w / 2 + 0.04, 1.1, depth + 0.0005]}>
        <planeGeometry args={[0.06, 0.036]} />
        <meshStandardMaterial map={sticker} roughness={0.5} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- items on the island

function BenchBottles({ quality }: { quality: Quality }) {
  return (
    <group>
      {/* The burette stand is center stage; supplies sit off to the sides. */}
      <ReagentBottle x={-0.34} z={-0.18} label={["0.100 M", "NaOH"]} cap="#00284d" quality={quality} />
      <ReagentBottle x={-0.47} z={-0.29} label={["Unknown", "HCl"]} cap="#9f1d1d" quality={quality} />
      <WashBottle x={0.3} z={0.1} />
      <Beaker x={-0.19} z={0.17} quality={quality} />
      <SafetyGoggles x={-0.58} z={0.06} />
    </group>
  );
}

function ReagentBottle({ x, z, label, cap, quality }: { x: number; z: number; label: [string, string]; cap: string; quality: Quality }) {
  const glass = useGlass(quality, 0.004);
  const h = 0.17;
  const r = 0.042;
  const profile = useMemo(() => v2(bottleProfile(h, r)), []);
  const liquid = useMemo(() => v2([[0, 0.004], [r - 0.003, 0.004], [r - 0.003, h * 0.6], [0, h * 0.6]]), []);
  const tex = useMemo(
    () => labelTexture([{ text: label[0], size: 64, weight: 700, color: "#003260" }, { text: label[1], size: 72, weight: 800, color: "#003260" }], { width: 512, height: 300 }),
    [label],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[x, 0, z]}>
      <mesh renderOrder={1}>
        <latheGeometry args={[liquid, 32]} />
        <meshPhysicalMaterial color="#e8f1f8" transparent opacity={0.25} roughness={0.05} depthWrite={false} />
      </mesh>
      <mesh material={glass} castShadow>
        <latheGeometry args={[profile, 48]} />
      </mesh>
      <mesh position={[0, h + 0.012, 0]} castShadow>
        <cylinderGeometry args={[r * 0.5, r * 0.5, 0.026, 32]} />
        <meshStandardMaterial color={cap} roughness={0.45} />
      </mesh>
      <mesh position={[0, h * 0.4, 0]}>
        <cylinderGeometry args={[r + 0.0006, r + 0.0006, h * 0.36, 48, 1, true, -0.8, 1.6]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
    </group>
  );
}

function WashBottle({ x, z }: { x: number; z: number }) {
  const profile = useMemo(() => v2([[0, 0], [0.036, 0], [0.04, 0.008], [0.04, 0.15], [0.03, 0.18], [0.016, 0.19], [0, 0.19]]), []);
  const nozzle = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0, 0.25, 0),
      new THREE.Vector3(0.02, 0.27, 0.01),
      new THREE.Vector3(0.06, 0.255, 0.03),
    ]);
    return new THREE.TubeGeometry(curve, 24, 0.0028, 10, false);
  }, []);
  const tex = useMemo(
    () => labelTexture([{ text: "DISTILLED", size: 54, weight: 800, color: "#1d4f91" }, { text: "WATER", size: 54, weight: 800, color: "#1d4f91" }], { width: 512, height: 220, background: "#e9f2fb" }),
    [],
  );
  useEffect(
    () => () => {
      nozzle.dispose();
      tex.dispose();
    },
    [nozzle, tex],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, -0.6, 0]}>
      <mesh castShadow>
        <latheGeometry args={[profile, 40]} />
        <meshPhysicalMaterial color="#f3f6f8" roughness={0.38} transparent opacity={0.92} sheen={0.3} />
      </mesh>
      <mesh position={[0, 0.198, 0]} castShadow>
        <cylinderGeometry args={[0.018, 0.018, 0.02, 24]} />
        <meshStandardMaterial color="#1d4f91" roughness={0.5} />
      </mesh>
      <mesh geometry={nozzle} castShadow>
        <meshStandardMaterial color="#f1f1ee" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.08, 0]}>
        <cylinderGeometry args={[0.0406, 0.0406, 0.06, 40, 1, true, -0.8, 1.6]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
    </group>
  );
}

function Beaker({ x, z, quality }: { x: number; z: number; quality: Quality }) {
  const glass = useGlass(quality, 0.002);
  const profile = useMemo(
    () => v2([[0, 0], [0.034, 0], [0.036, 0.003], [0.036, 0.095], [0.038, 0.098], [0.0345, 0.098], [0.0345, 0.0025], [0, 0.0025]]),
    [],
  );
  return (
    <group position={[x, 0, z]}>
      <mesh material={glass} castShadow>
        <latheGeometry args={[profile, 48]} />
      </mesh>
      <mesh position={[0, 0.012, 0]} renderOrder={1}>
        <cylinderGeometry args={[0.034, 0.034, 0.02, 40]} />
        <meshPhysicalMaterial color="#e9f1f6" transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Safety goggles lying on the bench: clear wrap-around lens, blue frame and strap. */
function SafetyGoggles({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0.028, z]} rotation={[0, 0.5, 0]}>
      <mesh rotation={[0, 0, 0]} scale={[1, 0.55, 0.6]}>
        <torusGeometry args={[0.08, 0.004, 8, 48, Math.PI]} />
        <meshStandardMaterial color="#1f4fa8" roughness={0.5} />
      </mesh>
      <mesh scale={[1, 0.55, 0.6]}>
        <sphereGeometry args={[0.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial color="#eef6fb" transparent opacity={0.25} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.022, -0.02]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.075, 0.006, 6, 48, Math.PI]} />
        <meshStandardMaterial color="#1b2430" roughness={0.8} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- details

/** Dark vinyl cove base along the walls. */
function Baseboards() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3a4250", roughness: 0.55 }), []);
  const h = 0.1;
  const y = ROOM.floor + h / 2;
  const d = 0.012;
  const w = ROOM.x1 - ROOM.x0;
  const depth = ROOM.z1 - ROOM.z0;
  return (
    <group>
      <mesh position={[0, y, ROOM.z0 + d / 2]} material={mat}>
        <boxGeometry args={[w, h, d]} />
      </mesh>
      <mesh position={[0, y, ROOM.z1 - d / 2]} material={mat}>
        <boxGeometry args={[w, h, d]} />
      </mesh>
      {[ROOM.x0 + d / 2, ROOM.x1 - d / 2].map((x) => (
        <mesh key={x} position={[x, y, (ROOM.z0 + ROOM.z1) / 2]} material={mat}>
          <boxGeometry args={[d, h, depth]} />
        </mesh>
      ))}
    </group>
  );
}

/** A raised service spine along the back of the island: gas taps and power outlets. */
function ServiceSpine() {
  const steel = useMaterial("brushedSteel");
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e8ecef", roughness: 0.5 }), []);
  const brass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c9a24a", roughness: 0.35, metalness: 1 }), []);
  const z = ISLAND.z0 + 0.04;
  const x0 = ISLAND.x0 + 0.12;
  const x1 = ISLAND.x1 - 0.12;
  const h = 0.11;
  const stations = [-0.9, -0.3, 0.75, 1.25];
  return (
    <group>
      <RoundedBox args={[x1 - x0, h, 0.07]} radius={0.008} position={[(x0 + x1) / 2, h / 2, z]} material={body} castShadow receiveShadow />
      {stations.map((x) => (
        <group key={x} position={[x, 0, z + 0.036]}>
          {/* Duplex outlet with a steel cover plate */}
          <mesh position={[0.07, h * 0.52, 0]} material={steel}>
            <boxGeometry args={[0.07, 0.11 * 0.75, 0.004]} />
          </mesh>
          {[0.018, -0.018].map((dy) => (
            <mesh key={dy} position={[0.07, h * 0.52 + dy, 0.0025]}>
              <boxGeometry args={[0.03, 0.022, 0.002]} />
              <meshStandardMaterial color="#f4f4f1" roughness={0.5} />
            </mesh>
          ))}
          {/* Gas tap: brass body, serrated nozzle, yellow lever handle */}
          <mesh position={[-0.05, h * 0.55, 0.012]} rotation={[Math.PI / 2, 0, 0]} material={brass} castShadow>
            <cylinderGeometry args={[0.011, 0.012, 0.03, 20]} />
          </mesh>
          <mesh position={[-0.05, h * 0.55, 0.04]} rotation={[Math.PI / 2, 0, 0]} material={brass}>
            <cylinderGeometry args={[0.004, 0.005, 0.03, 12]} />
          </mesh>
          <mesh position={[-0.05, h * 0.55 + 0.016, 0.014]} rotation={[0, 0, 0.25]} castShadow>
            <boxGeometry args={[0.045, 0.008, 0.008]} />
            <meshStandardMaterial color="#f0c419" roughness={0.45} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Signs, a periodic table, a working wall clock and a fire extinguisher. */
function WallDetails() {
  const table = useMemo(() => periodicTableTexture(), []);
  const eyewash = useMemo(() => safetySignTexture("eyewash"), []);
  const goggles = useMemo(() => safetySignTexture("goggles"), []);
  const face = useMemo(() => clockFaceTexture(), []);
  useEffect(
    () => () => {
      [table, eyewash, goggles, face].forEach((t) => t.dispose());
    },
    [table, eyewash, goggles, face],
  );
  const hour = useRef<THREE.Mesh>(null);
  const minute = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const now = new Date();
    const m = now.getMinutes() + now.getSeconds() / 60;
    const h = (now.getHours() % 12) + m / 60;
    if (minute.current) minute.current.rotation.z = -(m / 60) * Math.PI * 2;
    if (hour.current) hour.current.rotation.z = -(h / 12) * Math.PI * 2;
  });
  const right = ROOM.x1 - 0.006;
  const left = ROOM.x0 + 0.006;
  return (
    <group>
      {/* Right wall: periodic table */}
      <mesh position={[right, 1.2, -2.62]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[1.08, 0.675]} />
        <meshStandardMaterial map={table} roughness={0.55} />
      </mesh>
      {/* Left wall: safety signs and the clock */}
      <mesh position={[left, 1.35, 0.55]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[0.28, 0.35]} />
        <meshStandardMaterial map={goggles} roughness={0.5} />
      </mesh>
      <mesh position={[left, 1.35, 1.05]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[0.28, 0.35]} />
        <meshStandardMaterial map={eyewash} roughness={0.5} />
      </mesh>
      <group position={[left + 0.02, 1.7, 1.75]} rotation={[0, Math.PI / 2, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.165, 0.165, 0.03, 48]} />
          <meshStandardMaterial color="#1b2430" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.0155]}>
          <circleGeometry args={[0.15, 48]} />
          <meshStandardMaterial map={face} roughness={0.3} />
        </mesh>
        <mesh ref={hour} position={[0, 0, 0.018]}>
          <planeGeometry args={[0.012, 0.16]} />
          <meshStandardMaterial color="#1b2430" />
        </mesh>
        <mesh ref={minute} position={[0, 0, 0.02]}>
          <planeGeometry args={[0.008, 0.24]} />
          <meshStandardMaterial color="#1b2430" />
        </mesh>
      </group>
      {/* Fire extinguisher on a bracket */}
      <group position={[left + 0.09, ROOM.floor + 0.62, 2.3]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.065, 0.065, 0.42, 32]} />
          <meshPhysicalMaterial color="#c0201a" roughness={0.3} clearcoat={0.8} />
        </mesh>
        <mesh position={[0, 0.23, 0]}>
          <sphereGeometry args={[0.065, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshPhysicalMaterial color="#c0201a" roughness={0.3} clearcoat={0.8} />
        </mesh>
        <mesh position={[0, 0.31, 0]}>
          <cylinderGeometry args={[0.018, 0.022, 0.05, 16]} />
          <meshStandardMaterial color="#2b2b2b" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[0.03, 0.34, 0]} rotation={[0, 0, -0.3]}>
          <boxGeometry args={[0.09, 0.012, 0.02]} />
          <meshStandardMaterial color="#2b2b2b" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[-0.05, 0.05, 0.05]} rotation={[0.3, 0, 0.2]}>
          <cylinderGeometry args={[0.008, 0.008, 0.38, 10]} />
          <meshStandardMaterial color="#111" roughness={0.8} />
        </mesh>
      </group>
    </group>
  );
}
