import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { TANK_AT } from "@/app/ui/labs/guided/things";
import { ballMaterial } from "@/app/ui/labs/shell/hologram/light";
import { PROJECTOR } from "@/app/ui/labs/shell/hologram/places";
import { turnByHand, turnWithTable } from "@/app/ui/labs/shell/hologram/turntable";
import { HoloWords } from "@/app/ui/labs/shell/hologram/words";
import { squeeze } from "./content";
import { chamberLook, lookOf, type Model } from "./model";

// The beating heart: real chambers and valves (Human Reference Atlas), with
// the big vessels drawn simply, and blood going round with the beat.

/** Where the beat is (0 to 1), and how many beats have gone by. Not React state: it changes every frame. */
export const beat = { t: 0, n: 0, /** Beats a second, as shown. 0: stopped. */ rate: 0.4 };

const K = 0.36 / 0.106;
/** From the heart file's own meters to the model's. */
const at = (x: number, y: number, z: number) => new THREE.Vector3((x - 0.019) * K, (y - 0.476) * K, (z - 0.0375) * K);
type Way = { side: "right" | "left"; points: THREE.Vector3[]; /** Which points are the atrium and the ventricle. */ atrium: number; ventricle: number; from: number; to: number };
const WAYS: Way[] = [
  { side: "right", points: [at(-0.022, 0.57, 0.022), at(-0.02, 0.53, 0.022), at(-0.018, 0.485, 0.034), at(-0.004, 0.46, 0.046), at(0.014, 0.446, 0.064), at(0.024, 0.475, 0.07), at(0.017, 0.508, 0.043), at(0.022, 0.535, 0.026), at(0.052, 0.55, 0.004)], atrium: 2, ventricle: 4, from: 1, to: 6 },
  { side: "right", points: [at(-0.022, 0.4, 0.016), at(-0.021, 0.437, 0.022), at(-0.018, 0.478, 0.034), at(-0.004, 0.458, 0.046), at(0.016, 0.442, 0.062), at(0.026, 0.475, 0.068), at(0.017, 0.508, 0.043), at(0.01, 0.533, 0.022), at(-0.03, 0.54, -0.004)], atrium: 2, ventricle: 4, from: 1, to: 6 },
  { side: "left", points: [at(0.075, 0.505, -0.022), at(0.04, 0.5, -0.008), at(0.012, 0.492, 0.006), at(0.022, 0.478, 0.012), at(0.046, 0.452, 0.044), at(0.028, 0.476, 0.036), at(0.0065, 0.5, 0.028), at(-0.004, 0.538, 0.03), at(0.008, 0.566, 0.008), at(0.03, 0.548, -0.022), at(0.032, 0.5, -0.045)], atrium: 2, ventricle: 4, from: 1, to: 6 },
];
const EACH = 54;
const BLUE = new THREE.Color("#4d8dff"), RED = new THREE.Color("#ff4a4a");
const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

export function Heart({ model, inside, words }: { model: Model; inside: boolean; words: boolean }) {
  const spin = useRef<THREE.Group>(null);
  const cells = useRef<THREE.InstancedMesh>(null);
  const meshes = useRef(new Map<string, THREE.Mesh>());
  const made = useMemo(() => {
    const curves = WAYS.map((w) => new THREE.CatmullRomCurve3(w.points));
    const tube = (c: THREE.CatmullRomCurve3, a: number, b: number, r: number) => {
      const pts = Array.from({ length: 24 }, (_, i) => c.getPoint(a + ((b - a) * i) / 23));
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, r, 20, false);
    };
    return {
      curves,
      vessels: WAYS.flatMap((w, i) => { const n = w.points.length - 1; return [{ side: w.side, g: tube(curves[i], 0, w.from / n, 0.03) }, { side: w.side, g: tube(curves[i], w.to / n, 1, 0.034) }]; }),
      ball: new THREE.SphereGeometry(0.0062, 10, 8),
      ballM: ballMaterial(null),
      jitter: Array.from({ length: EACH * WAYS.length }, (_, i) => { const r = (k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }; return { late: r(1), off: new THREE.Vector3(r(2) - 0.5, r(3) - 0.5, r(4) - 0.5).multiplyScalar(0.05), group: i % 3 }; }),
    };
  }, []);
  useEffect(() => () => { made.vessels.forEach((v) => v.g.dispose()); made.ball.dispose(); made.ballM.dispose(); }, [made]);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    if (spin.current) turnWithTable(spin.current);
    beat.t += Math.min(dt, 0.05) * beat.rate;
    while (beat.t >= 1) { beat.t -= 1; beat.n += 1; }
    const s = squeeze(beat.t);
    for (const [id, m] of meshes.current) {
      const c = model.middle.get(id)!;
      const k = /atrium/.test(id) ? 1 - 0.1 * s.atria : /ventric/.test(id) ? 1 - 0.13 * s.ventricles : 1;
      m.scale.setScalar(k);
      m.position.copy(c).multiplyScalar(1 - k);
    }
    const im = cells.current;
    if (!im) return;
    // Each drop takes three beats: into the atrium, down into the ventricle, out.
    let i = 0;
    WAYS.forEach((w, wi) => {
      const n = w.points.length - 1, a = w.atrium / n, v = w.ventricle / n;
      for (let k = 0; k < EACH; k += 1, i += 1) {
        const j = made.jitter[i], turn = (beat.n + j.group) % 3, t = beat.t, late = j.late * 0.18;
        const u = turn === 0 ? a * smooth((t - late) / 0.8) : turn === 1 ? a + (v - a) * smooth((t - late) / 0.44) : v + (1 - v) * smooth((t - 0.62 - late * 0.4) / 0.31);
        made.curves[wi].getPoint(Math.min(1, u), p);
        // Loose in the chambers, together in the vessels.
        const near = Math.max(0, 1 - Math.min(Math.abs(u - a), Math.abs(u - v)) * 7);
        p.addScaledVector(j.off, 0.45 + near);
        const size = u <= 0.004 || u >= 0.996 ? 0 : 1;
        im.setMatrixAt(i, m4.makeScale(size, size, size).setPosition(p));
      }
    });
    im.instanceMatrix.needsUpdate = true;
  });
  // The valves shut and open with the beat: a shut one is lit gold.
  const valves = useRef({ av: false, out: true });
  useFrame(() => {
    const out = beat.t < 0.62, av = !out;
    if (valves.current.av === av && valves.current.out === out && meshes.current.get("mitral_valve")?.userData.set) return;
    valves.current = { av, out };
    for (const [id, m] of meshes.current) {
      if (!/valve/.test(id)) continue;
      const shut = /mitral|tricuspid/.test(id) ? av : out;
      m.material = lookOf(shut ? "lit" : "solid", "heart", shut ? "#ffc24a" : "#6b7d88");
      m.userData.set = true;
    }
  });
  const sideOf = (id: string) => (/right/.test(id) ? "right" : "left");
  return (
    <group ref={spin} position={[TANK_AT.x, TANK_AT.y - 0.01, TANK_AT.z - PROJECTOR.z]} scale={0.8} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); turnByHand(e.nativeEvent); } }}>
      {model.parts.map((x) => {
        const chamber = /atrium|ventricle|septum/.test(x.id);
        return (
          <mesh
            key={x.id}
            ref={(m) => { if (m) meshes.current.set(x.id, m); else meshes.current.delete(x.id); }}
            geometry={model.geo.get(x.id)}
            material={!chamber ? lookOf("solid", "heart", "#b9707a") : inside ? chamberLook(sideOf(x.id)) : lookOf("solid", "heart", sideOf(x.id) === "right" ? "#5d86cf" : "#d8565a")}
            renderOrder={chamber && inside ? 3 : 0}
          />
        );
      })}
      {made.vessels.map((v, i) => <mesh key={i} geometry={v.g} material={chamberLook(v.side)} renderOrder={3} raycast={() => null} />)}
      <instancedMesh
        ref={(im) => {
          if (im && !im.instanceColor) for (let i = 0; i < EACH * WAYS.length; i += 1) im.setColorAt(i, WAYS[Math.floor(i / EACH)].side === "right" ? BLUE : RED);
          cells.current = im;
        }}
        args={[made.ball, made.ballM, EACH * WAYS.length]}
        frustumCulled={false}
        visible={inside}
        raycast={() => null}
      />
      {words && (
        <>
          <HoloWords text="right atrium" at={[-0.225, 0.03, 0.05]} color="#a9c8ff" />
          <HoloWords text="right ventricle" at={[-0.15, -0.165, 0.12]} color="#a9c8ff" />
          <HoloWords text="left atrium" at={[0.2, 0.09, -0.02]} color="#ffb3b0" />
          <HoloWords text="left ventricle" at={[0.27, -0.1, 0.05]} color="#ffb3b0" />
          <HoloWords text="aorta" at={[0.02, 0.365, 0]} color="#ffb3b0" />
          <HoloWords text="vena cava" at={[-0.235, 0.27, -0.03]} color="#a9c8ff" />
          <HoloWords text="to the lungs" at={[0.2, 0.26, 0]} color="#a9c8ff" />
        </>
      )}
    </group>
  );
}
