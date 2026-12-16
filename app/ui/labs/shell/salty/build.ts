import * as THREE from "three";
import type { Quality } from "../stage/quality";
import { armGeometry, bodyGeometry, jerseyGeometry } from "./body";
import type { FurStyle } from "./fur";
import { furAttributes } from "./fur-geometry";
import { COLORS, EYE, HINGE, MUZZLE_SCALE, aroundHead, earGeometry, gogglesGeometry, headGeometry, jawGeometry, mz, noseGeometry } from "./head";
import { ARM_SIDES, createSkeleton, plushBodyGeometry, plushBodySdf, plushPawGeometry, restPose } from "./rig";

// Salty's geometry, built once per lab: plain data, no React and no DOM, so a
// Web Worker can build it while the student reads the start card
// (build.worker.ts, load.ts). On the main thread it froze the page for
// seconds (the plush body and paws are sculpted from distance fields).

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);


type Paint = (p: THREE.Vector3, n: THREE.Vector3) => { color: THREE.Color; length: number; flow: THREE.Vector3 };
const lying = (n: THREE.Vector3, d: THREE.Vector3, k: number) => {
  const f = d.clone().addScaledVector(n, -d.dot(n));
  return f.lengthSq() < 1e-8 ? f : f.normalize().multiplyScalar(k);
};
const plain = (color: THREE.Color, length: number, flow = v(0, -1, 0)): Paint => (_p, n) => ({ color, length, flow: lying(n, flow, 0.8) });
/** A capsule from its top joint (origin) down to `length` along −y. */
const limb = (r: number, length: number, paint: Paint, radial = 20) =>
  furAttributes(new THREE.CapsuleGeometry(r, length, 6, radial, 4).translate(0, -length / 2, 0), paint);

/** The skinned body and paws (plush), sculpted in the skeleton's rest pose. */
function plushGeometry(quality: Quality) {
  const { matrices } = restPose(createSkeleton());
  const { sdf } = plushBodySdf(matrices);
  const cell = quality === "high" ? 0.004 : quality === "medium" ? 0.0048 : 0.006;
  const pawCell = quality === "high" ? 0.0012 : quality === "medium" ? 0.0015 : 0.002;
  return {
    body: plushBodyGeometry(matrices, cell),
    paws: ARM_SIDES.map((_, arm) => plushPawGeometry(matrices, arm, pawCell)),
    /** What's under the jersey. */
    under: (x: number, y: number, z: number) => sdf(x, y, z, null),
  };
}

export function buildSaltyGeometry(quality: Quality, furStyle: FurStyle) {
  const detail = quality === "high" ? 84 : quality === "medium" ? 68 : 52;
  const white = COLORS.white;
  const head = headGeometry(detail);
  const jaw = jawGeometry(Math.round(detail * 0.55));
  const nose = noseGeometry();
  const ear = earGeometry();

  // Torso, arms and jersey (body.ts). Strand fur: rigid parts (shells can't
  // be skinned). Plush: the torso and arms one skinned surface, and each
  // paw another, so shoulders, elbows, wrists and knuckles bend smoothly (rig.ts).
  const strands = furStyle === "strands";
  const body = strands ? bodyGeometry(quality === "high" ? 64 : quality === "medium" ? 52 : 40) : null;
  const { upper, fore } = strands ? armGeometry(quality === "low" ? 24 : 32) : { upper: null, fore: null };
  const plush = strands ? null : plushGeometry(quality);
  // Fitted to the plush body, its armholes clear the shoulders.
  const jersey = jerseyGeometry(plush?.under);
  const palm = furAttributes(new THREE.SphereGeometry(1, 28, 18).scale(0.029, 0.033, 0.016).translate(0, -0.026, 0), plain(white, 0.004));
  const finger1 = limb(0.0092, 0.019, plain(white, 0.003), 14);
  const finger2 = limb(0.0084, 0.014, plain(white, 0.0026), 14);
  const thumb1 = limb(0.0095, 0.016, plain(white, 0.003), 14);
  const thumb2 = limb(0.0088, 0.012, plain(white, 0.0026), 14);

  // Eyes: white, blue iris (with pupil and limbal ring), a clear cornea for highlights.
  const sclera = new THREE.SphereGeometry(EYE.r, 40, 24);
  // Iris: a cap of the eyeball (just outside it), mapped flat from the front.
  const irisAngle = 0.86;
  const irisR = EYE.r * Math.sin(irisAngle);
  const iris = new THREE.SphereGeometry(EYE.r * 1.004, 48, 16, 0, Math.PI * 2, 0, irisAngle).rotateX(Math.PI / 2);
  {
    const pos = iris.getAttribute("position");
    const uv = iris.getAttribute("uv");
    for (let i = 0; i < pos.count; i += 1) uv.setXY(i, 0.5 + pos.getX(i) / (2 * irisR), 0.5 + pos.getY(i) / (2 * irisR));
  }
  const cornea = new THREE.SphereGeometry(EYE.r * 1.025, 40, 24);
  const lid = (upperLid: boolean) => {
    const g = new THREE.SphereGeometry(EYE.r * 1.1, 48, 14, 0, Math.PI * 2, upperLid ? 0 : Math.PI / 2, Math.PI / 2);
    const pos = g.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 1) {
      const elev = Math.abs(Math.asin(THREE.MathUtils.clamp(pos.getY(i) / (EYE.r * 1.1), -1, 1)));
      c.copy(COLORS.black).lerp(upperLid ? COLORS.cream : COLORS.white, THREE.MathUtils.smoothstep(elev, 0.12, 0.3));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return g;
  };
  const upperLid = lid(true);
  const lowerLid = lid(false);
  // Mouth: dark inside, tongue, fangs.
  // (Sized for the base muzzle, then enlarged and moved with it: see mz.)
  const [mx, my, mzs] = MUZZLE_SCALE;
  const mouth = new THREE.SphereGeometry(1, 32, 16).scale(0.025 * mx, 0.009 * my, 0.058 * mzs).translate(...mz([0, -0.057, 0.07]));
  const tongueAt = mz([0, -0.0615, 0.082]);
  const tongue = new THREE.SphereGeometry(1, 32, 16)
    .scale(0.0195 * mx, 0.0062 * my, 0.05 * mzs)
    .translate(tongueAt[0] - HINGE[0], tongueAt[1] - HINGE[1], tongueAt[2] - HINGE[2]);
  const fang = new THREE.ConeGeometry(0.0024, 0.0085, 12);
  const lowerFangGeo = new THREE.ConeGeometry(0.0019, 0.006, 12);
  const claw = new THREE.ConeGeometry(0.0034, 0.009, 10).rotateX(Math.PI).translate(0, -0.0045, 0);

  // Splash goggles (a good safety example): a clear wrap-around lens with a
  // rubber frame along its edges, and a strap round his head.
  const goggles = gogglesGeometry();
  const tube = (pts: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, r, 8, false);
  const splash = {
    frame: [
      tube(goggles.top, 0.0034),
      tube(goggles.bottom, 0.0034),
      ...[0, goggles.top.length - 1].map((end) =>
        tube([goggles.bottom[end], goggles.bottom[end].clone().lerp(goggles.top[end], 0.5).multiplyScalar(1.01), goggles.top[end]], 0.0045),
      ),
    ],
    strap: tube(aroundHead(EYE.y + 0.005, 0.03, 0.0065, goggles.ends, Math.PI * 2 - goggles.ends, 48), 0.0034),
  };
  const hit = new THREE.CapsuleGeometry(0.2, 0.42, 4, 12);
  return { head, jaw, nose, ear, body, plush: plush && { body: plush.body, paws: plush.paws }, jersey: jersey.geometry, layout: jersey.layout, upper, fore, palm, finger1, finger2, thumb1, thumb2, sclera, iris, irisR, cornea, upperLid, lowerLid, mouth, tongue, fang, lowerFang: lowerFangGeo, claw, hit, goggles, splash };
}
export type SaltyGeometry = ReturnType<typeof buildSaltyGeometry>;