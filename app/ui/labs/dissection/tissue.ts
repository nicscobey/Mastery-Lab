import * as THREE from "three";
import type { Fold, Motion, Region } from "@/lib/labs/dissection/region";
import { SKIN_TONES } from "@/lib/labs/dissection/skin";

// Tissue that folds back and moves. A layer folds along a line that travels
// from its free edge to where it stays joined: past the line it goes round a
// small bend, then on, flat, at the angle it has been opened to.

const V = (p: readonly [number, number, number]) => new THREE.Vector3(...p);
const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

export type FoldNow = { /** Round folds: the upright line it goes round (x, z), how far out, and where on it the fold is now (radians). It is unrolled flat as it opens. */ uRound: { value: THREE.Vector4 }; uWay: { value: number }; uH: { value: THREE.Vector3 }; uU: { value: THREE.Vector3 }; uN: { value: THREE.Vector3 }; uOpen: { value: number }; uBend: { value: number }; /** An open layer lies behind the ones opened after it, however close: this far, in meters. */ uBehind: { value: number } };
export const flat = (): FoldNow => ({ uRound: { value: new THREE.Vector4() }, uWay: { value: 1 }, uH: { value: new THREE.Vector3() }, uU: { value: new THREE.Vector3(1, 0, 0) }, uN: { value: new THREE.Vector3(0, 0, 1) }, uOpen: { value: 0 }, uBend: { value: 0.01 }, uBehind: { value: 0 } });
/** Sets a fold `p` of the way open, 0 to 1. In the region's own units. */
export function setFold(now: FoldNow, fold: Fold, p: number, region: Region, behind = 0) {
  now.uBehind.value = behind * smooth(p);
  const k = region.scale, c = region.center, t = smooth(p);
  now.uOpen.value = THREE.MathUtils.degToRad(fold.open) * smooth(p * 1.25);
  now.uBend.value = fold.bend * k;
  if (fold.kind === "round") {
    const a = THREE.MathUtils.degToRad(fold.from + (fold.to - fold.from) * t), s = Math.sin(a), q = Math.cos(a);
    now.uH.value.set((s * fold.r - c[0]) * k, 0, (fold.middle + q * fold.r - c[2]) * k);
    const way = fold.to < fold.from ? -1 : 1;
    now.uU.value.set(-q * way, 0, s * way);
    now.uWay.value = Math.max(fold.from, fold.to) > 180 ? way * 2 : way;
    now.uRound.value.set(-c[0] * k, (fold.middle - c[2]) * k, fold.r * k, a);
    now.uN.value.set(s, 0, q);
  } else {
    now.uH.value.copy(V(fold.from)).lerp(V(fold.to), t).sub(V(c)).multiplyScalar(k);
    now.uU.value.set(...fold.along);
    now.uN.value.set(...fold.out);
  }
}
/** The same fold as the shader's, for one point: where the handle is. */
export function folded(p: THREE.Vector3, now: FoldNow) {
  const H = now.uH.value, U = now.uU.value, N = now.uN.value, open = now.uOpen.value, bend = now.uBend.value;
  const R = now.uRound.value;
  if (R.z > 0) {
    let at = Math.atan2(p.x - R.x, p.z - R.y); if (Math.abs(now.uWay.value) > 1.5 && at < 0) at += Math.PI * 2;
    const d = (R.w - at) * R.z * Math.sign(now.uWay.value), h = Math.hypot(p.x - R.x, p.z - R.y) - R.z;
    if (d <= 0 || open < 1e-4) return p;
    const a = Math.min(d / bend, open), on = d - bend * a, y = p.y;
    p.copy(H).addScaledVector(U, (bend - h) * Math.sin(a) + on * Math.cos(a)).addScaledVector(N, bend - (bend - h) * Math.cos(a) + on * Math.sin(a)).setY(y);
    return p;
  }
  const rel = p.clone().sub(H), d = rel.dot(U), h = rel.dot(N);
  if (d <= 0 || open < 1e-4) return p;
  const a = Math.min(d / bend, open), on = d - bend * a;
  return p.addScaledVector(U, -d).addScaledVector(N, -h)
    .addScaledVector(U, (bend - h) * Math.sin(a) + on * Math.cos(a))
    .addScaledVector(N, bend - (bend - h) * Math.cos(a) + on * Math.sin(a));
}

/** The movement under way, shared by everything on the table. */
const moves = {
  uAt: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uAxis: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
  uBy: { value: new THREE.Vector2() }, uFrom: { value: new THREE.Vector2(0, 0) }, uTo: { value: new THREE.Vector2(1, 1) }, uSqueeze: { value: 0 },
};
export function setMotion(m: Motion | null, t: number, region: Region) {
  if (!m) { moves.uBy.value.set(0, 0); moves.uSqueeze.value = 0; return; }
  const k = region.scale, c = region.center, by: number[] = [], lo: number[] = [], hi: number[] = [];
  m.turns.forEach((r, i) => {
    moves.uAt.value[i].copy(V(r.at)).sub(V(c)).multiplyScalar(k);
    moves.uAxis.value[i].set(...r.axis);
    by.push(THREE.MathUtils.degToRad(r.by) * t); lo.push((r.low - c[1]) * k); hi.push((r.high - c[1]) * k);
  });
  moves.uBy.value.set(by[0], by[1]); moves.uFrom.value.set(lo[0], lo[1]); moves.uTo.value.set(hi[0], hi[1]);
  moves.uSqueeze.value = (m.squeeze ?? 0) * t;
}

/** Where the light comes from, as the student sees it: it moves with them, so the underside is lit too. */
const light = { uKey: { value: new THREE.Vector3(-0.45, 0.65, 0.62) }, uFill: { value: new THREE.Vector3(0.7, 0.1, 0.5) } };
/** The region, as the camera sees it: its middle, the line it lies along, and how far round that line stays clear (0: nothing is cleared). The rest of the body isn't drawn where it would stand in front. */
const clear = { uMid: { value: new THREE.Vector3() }, uLine: { value: new THREE.Vector3(0, 1, 0) }, uClear: { value: 0 }, uCut: { value: 0 }, uLong: { value: 1 }, uKeep: { value: 0 }, uLeg: { value: 0 } };
/** For the left leg: 1 leaves its own skin alone (the foot and the belly reach far in front of it), 2 folds the hip cloth back from over the thigh as well. */
export function setLeg(how: 0 | 1 | 2) { clear.uLeg.value = how; }
/** `keep`: the cloth stays, whatever it covers. `cut`: how far the region's own skin is open, 0 to 1. Until it is, the body is whole from every side: clearing it would show what's inside before anything is peeled. */
export function setClear(mid: THREE.Vector3, line: THREE.Vector3, r: number, long: number, keep: boolean, cut: number) { clear.uCut.value = cut; clear.uKeep.value = keep ? 1 : 0; clear.uLong.value = long; clear.uMid.value.copy(mid); clear.uLine.value.copy(line); clear.uClear.value = r; }

/** The skin, shared by everything that has it, on both bodies: its color, and how much more soft light it gets, so that a darker skin shows its shape as well as a lighter one. The color itself is never changed by the light it needs. */
const skin = { uColor: { value: new THREE.Color() }, uSoft: { value: 0 } };
export function setSkin(tone: number) { const t = SKIN_TONES[tone]; skin.uColor.value.set(t.color); skin.uSoft.value = t.soft; }

/** The body's arms, turned at the shoulder when it lies face down: how far, about what. The right arm mirrors the left. */
const arms = { uArm: { value: 0 }, uShoulder: { value: new THREE.Vector3() }, uHinge: { value: new THREE.Vector3(1, 0, 0) } };
export function setArms(by: number, shoulder: THREE.Vector3, hinge: THREE.Vector3) { arms.uArm.value = by; arms.uShoulder.value.copy(shoulder); arms.uHinge.value.copy(hinge); }
/** A region's own skin while it's closed: from the region's meters to the body's packed numbers, and back to where the body lies now. */
const settled = { uToBody: { value: new THREE.Matrix4() }, uFromBody: { value: new THREE.Matrix4() } };
export function setSettled(to: THREE.Matrix4, from: THREE.Matrix4) { settled.uToBody.value.copy(to); settled.uFromBody.value.copy(from); }
/** How far this skin goes along with the skin round it when the arms turn, 0 to 1; 0 is stiff, as the muscles under it are. */
export const settle = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uSettle.value = by; };
/** Where the cloths lie on this body, in its packed numbers: the hips' lower and upper edge and half their width; the same for the chest (none: 0). And where the cloth folds back for the left thigh: the heights where the legs part, and how high it goes at the back. */
const cloths = { uHips: { value: new THREE.Vector3(-0.066, 0.084, 0.083) }, uChest: { value: new THREE.Vector3() }, uPart: { value: new THREE.Vector3() } };
export function setCloths({ hips, chest, part }: { hips: readonly [number, number, number]; chest: readonly [number, number, number]; part: readonly [number, number, number] }) { cloths.uHips.value.set(...hips); cloths.uChest.value.set(...chest); cloths.uPart.value.set(...part); }
const REACH = `attribute float arm; uniform float uArm; uniform vec3 uShoulder; uniform vec3 uHinge;
  vec3 turn(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }
  void reach(inout vec3 p, inout vec3 n) {
    if (arm == 0.0) return;
    float s = sign(arm), a = uArm * abs(arm); vec3 at = vec3(uShoulder.x * s, uShoulder.yz), k = vec3(uHinge.x, uHinge.yz * s);
    p = turn(p - at, k, a) + at; n = turn(n, k, a);
  }`;
const VERTEX = `attribute vec2 grain; attribute float ends; ${REACH}
  uniform vec3 uH; uniform vec3 uU; uniform vec3 uN; uniform float uOpen; uniform float uBend; uniform float uBehind; uniform vec4 uRound; uniform float uWay; uniform mat4 uToBody; uniform mat4 uFromBody; uniform float uSettle;
  uniform vec3 uAt[2]; uniform vec3 uAxis[2]; uniform vec2 uBy; uniform vec2 uFrom; uniform vec2 uTo; uniform float uSqueeze; uniform vec2 uMoves;
  varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vG; varying float vE;
  float ease(float x) { float c = clamp(x, 0.0, 1.0); return c * c * (3.0 - 2.0 * c); }
  void main() {
    vec3 p = position, n = normal;
    vP = position; vG = grain; vE = ends;
    if (uSettle > 0.0) {
      vec3 q = (uToBody * vec4(p, 1.0)).xyz, m = normalize(mat3(uToBody) * n);
      reach(q, m);
      p = mix(p, (uFromBody * vec4(q, 1.0)).xyz, uSettle); n = normalize(mix(n, normalize(mat3(uFromBody) * m), uSettle));
    } else if (uSettle < 0.0) reach(p, n);
    vec3 rel = p - uH;
    float d = dot(rel, uU), h = dot(rel, uN);
    float back = 0.0, more = 0.0;
    if (uRound.z > 0.0) {
      vec2 o = p.xz - uRound.xy;
      float at = atan(o.x, o.y); if (abs(uWay) > 1.5 && at < 0.0) at += 6.2831853;
      more = uRound.w - at; d = more * uRound.z * sign(uWay); h = length(o) - uRound.z;
    }
    if (d > 0.0 && uOpen > 0.0001) {
      back = uBehind * min(1.0, d / uBend);
      float a = min(d / uBend, uOpen), on = d - uBend * a, s = sin(a), c = cos(a);
      if (uRound.z > 0.0) {
        n = vec3(n.x * cos(more) + n.z * sin(more), n.y, n.z * cos(more) - n.x * sin(more));
        p = vec3(uH.x, p.y, uH.z) + uU * ((uBend - h) * s + on * c) + uN * (uBend - (uBend - h) * c + on * s);
      } else p += uU * ((uBend - h) * s + on * c - d) + uN * (uBend - (uBend - h) * c + on * s - h);
      float nu = dot(n, uU), nn = dot(n, uN);
      n += uU * (nu * c - nn * s - nu) + uN * (nu * s + nn * c - nn);
    }
    float y = p.y;
    for (int i = 0; i < 2; i++) {
      float a = uBy[i] * (uMoves[i] < 0.0 ? ease((y - uFrom[i]) / (uTo[i] - uFrom[i])) : uMoves[i]);
      p = turn(p - uAt[i], uAxis[i], a) + uAt[i];
      n = turn(n, uAxis[i], a);
    }
    p.z -= uSqueeze * 0.04 * exp(-pow(y / 0.094, 2.0)) * smoothstep(-0.02, 0.09, p.z);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalMatrix * n; vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
    vec4 far = projectionMatrix * vec4(mv.xy, mv.z - back, 1.0);
    gl_Position.z = far.z / far.w * gl_Position.w;
  }`;
const FRAGMENT = `varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vG; varying float vE; uniform float uEnds; uniform float uInside; uniform float uFat;
  uniform vec3 uKey; uniform vec3 uFill; uniform vec3 uMid; uniform vec3 uLine; uniform float uClear; uniform float uCut; uniform float uLong; uniform float uKeep; uniform vec3 uHips; uniform vec3 uChest; uniform vec3 uPart; uniform float uLeg; uniform float uRest; uniform float uGone; uniform float uDim; uniform float uLit;
  uniform vec3 uColor; uniform vec3 uTendon; uniform float uFiber; uniform float uSoft; uniform float uGlow; uniform float uWet; uniform float uAlpha;
  float hash(float x) { return fract(sin(x * 127.1) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  void main() {
    float gone = uGone, shadow = 0.0;
    // The cloth folded back from the left thigh: the middle, the other leg and the seat stay covered.
    if (uRest > 1.5 && uLeg > 1.5 && (vP.z > -0.007 ? vP.x > mix(0.0054, 0.0171, smoothstep(uPart.x, uPart.y, vP.y)) : vP.x > 0.0054 && vP.y < uPart.z)) discard;
    float own = uLeg > 0.5 && vP.x > (vP.y > (vP.z < 0.0 ? min(uPart.z, uPart.y + 0.03) : uPart.y + 0.03) ? -0.03 : 0.0) && vP.x < (uRest > 1.5 ? 1.0 : 0.086) ? 0.0 : 1.0;
    if (uRest > 0.5 && uClear > 0.0 && !(uRest > 1.5 && uKeep > 0.5)) {
      // Where this line of sight passes nearest to the region's own line: how near, how far along it, and how far in front of that this is.
      vec3 sight = normalize(-vV), from = -vV - uMid;
      float b = dot(sight, uLine), d = -dot(sight, uMid), e = -dot(uLine, uMid), under = max(1.0 - b * b, 0.02);
      float s = (b * e - d) / under, t = (e - b * d) / under, off = length(vec2(length(sight * s - uMid - uLine * t), max(abs(t) - uLong, 0.0)));
      // Round the hips and the chest the skin always goes before the cloth over it does, and further out.
      float hips = uRest < 1.5 && ((vP.y > uHips.x && vP.y < uHips.y && abs(vP.x) < uHips.z) || (vP.y > uChest.x && vP.y < uChest.y && abs(vP.x) < uChest.z && vP.z > 0.0)) ? (uLeg > 0.5 ? 0.15 : 1.0) : 0.0;
      // The limb itself always stays: only what's clear of its line can go.
      float away = length(cross(from, uLine));
      gone = max(gone, uCut * smoothstep(uClear * 1.3, uClear * 1.45, s - length(vV) + hips * uClear) * smoothstep(1.05, 1.2, away / uClear + hips) * (1.0 - smoothstep(uClear * 1.15, uClear * 1.2, off - hips * uClear * 0.5)) * own);
      // The inside of the body is in shadow, except at the region's own edges.
      if (uRest < 1.5 && !gl_FrontFacing) shadow = smoothstep(1.1, 1.6, away / uClear);
    }
    if (gone > 0.001 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < gone) discard;
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), v = normalize(vV);
    float facing = clamp(dot(n, v), 0.0, 1.0);
    // Fibers: long streaks of light and dark, in bundles, that wander a little.
    float across = vG.x + 0.5 * sin(vP.y * 90.0 + vP.x * 60.0);
    float near = clamp(1.5 - fwidth(across) * 0.9, 0.0, 1.0);
    float streak = (noise(across * 0.42) - 0.5) * 0.6 + (noise(across * 1.3 + 7.0) - 0.5) * 0.6 * near;
    float groove = smoothstep(0.32, 0.0, abs(fract(across * 0.16 + noise(across * 0.05) * 0.8) - 0.5)) ;
    vec3 base = mix(uColor * (1.0 + uFiber * (streak * 0.75 - groove * 0.28)), uTendon * (1.0 + uFiber * streak * 0.22), clamp(vG.y, 0.0, 1.0) * uFat);
    if (!gl_FrontFacing) base = mix(base, vP.y > 0.27 ? uColor * 0.5 : uTendon * 0.62, uInside);
    // Where a muscle starts, red; where it ends, blue: its fibers still show.
    base = mix(base, (vE > 0.0 ? vec3(1.0, 0.09, 0.05) : vec3(0.06, 0.26, 1.0)) * (1.0 + 0.45 * streak * uFiber), min(1.0, abs(vE)) * 0.86 * uEnds);
    base = mix(base, mix(vec3(dot(base, vec3(0.3, 0.55, 0.15))), base, 0.35) * 0.5, uDim);
    float key = clamp(dot(n, normalize(uKey)), 0.0, 1.0);
    float fill = clamp(dot(n, normalize(uFill)), 0.0, 1.0);
    vec3 c = base * (0.2 + 0.72 * key + 0.16 * fill);
    vec3 half_ = normalize(normalize(uKey) + v);
    c += vec3(1.0, 0.94, 0.9) * uWet * (1.0 - 0.7 * uDim) * pow(clamp(dot(n, half_), 0.0, 1.0), 38.0) * (0.75 + streak * uFiber);
    c += vec3(0.05, 0.2, 0.28) * pow(1.0 - facing, 3.0);
    // More soft light for a darker skin: from the front and over the shoulder, on the skin and not on the fat.
    c += uSoft * (1.0 - 0.5 * uDim) * (1.0 - clamp(vG.y, 0.0, 1.0) * uFat) * (gl_FrontFacing ? 1.0 : 0.0) * (base * (0.35 + 0.5 * fill) + vec3(0.085, 0.075, 0.068) * (pow(clamp(dot(n, half_), 0.0, 1.0), 9.0) + 0.5 * pow(1.0 - facing, 2.0)));
    c += max(uColor, vec3(0.3, 0.16, 0.1) * uSoft) * uGlow + base * 0.22 * uEnds * min(1.0, abs(vE));
    c = mix(c, vec3(0.035, 0.022, 0.018), shadow);
    c = c * (1.0 + 0.45 * uLit) + vec3(1.0, 0.78, 0.36) * uLit * (0.07 + 0.75 * pow(1.0 - facing, 1.8));
    gl_FragColor = vec4(c, uAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
export type Kind = "skin" | "muscle" | "bone" | "gut" | "liver" | "origin" | "insertion" | "place" | "chosen" | "faint" | "tendon" | "artery" | "vein" | "body" | "cloth";
const LOOKS: Record<Kind, { color: string; tendon?: string; fiber?: number; glow?: number; wet?: number; alpha?: number }> = {
  // Skin's color is set by `setSkin`: this lab has no default one.
  skin: { color: "#000000", tendon: "#e8bf62", wet: 0.05 },
  muscle: { color: "#b23a34", tendon: "#d3c6b2", fiber: 1, wet: 0.2 },
  bone: { color: "#e6dabd", wet: 0.06 },
  gut: { color: "#d99a86", wet: 0.32 },
  liver: { color: "#8d3a30", wet: 0.32 },
  origin: { color: "#ff4a3d", glow: 0.45 },
  insertion: { color: "#3f8bff", glow: 0.45 },
  place: { color: "#ffc24a", glow: 0.35 },
  chosen: { color: "#6fe9ab", glow: 0.5 },
  tendon: { color: "#d3c6b2", wet: 0.1 },
  artery: { color: "#d8232f", wet: 0.3 },
  vein: { color: "#3d62c9", wet: 0.3 },
  body: { color: "#000000", tendon: "#e8bf62", wet: 0.05 },
  cloth: { color: "#9fc3cc", wet: 0 },
  faint: { color: "#a8413a", tendon: "#cfc6b8", fiber: 0.6, alpha: 0.34 },
};
// All of them are drawn in the later, see-through pass, though most are solid: so they come after the backdrop (dissect.tsx).
/** A material for one kind of tissue, folding with `fold`. */
export function tissue(kind: Kind, fold: FoldNow = flat()) {
  const l = LOOKS[kind], color = new THREE.Color(l.color), through = (l.alpha ?? 1) < 1, spot = ["origin", "insertion", "place", "chosen"].includes(kind);
  return new THREE.ShaderMaterial({
    uniforms: { ...fold, ...moves, ...arms, ...settled, /** Below 0: the body's own skin. */ uSettle: { value: -1 }, ...cloths, ...light, ...clear, uRest: { value: kind === "body" ? 1 : kind === "cloth" ? 2 : 0 }, uGone: { value: 0 }, uDim: { value: 0 }, uLit: { value: 0 }, /** For each turn of a movement: 1 all of it, 0 none, -1 by height. */ uMoves: { value: new THREE.Vector2(-1, -1) }, uColor: { value: color }, uTendon: { value: new THREE.Color(l.tendon ?? l.color) }, uFiber: { value: l.fiber ?? 0 }, uSoft: { value: 0 }, uGlow: { value: l.glow ?? 0 }, uEnds: { value: 0 }, uInside: { value: kind === "body" ? 1 : 0 }, uFat: { value: 1 }, uWet: { value: l.wet ?? 0 }, uAlpha: { value: l.alpha ?? 1 }, ...((kind === "skin" || kind === "body") && skin) },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, toneMapped: false, transparent: true, forceSinglePass: true, depthWrite: !through,
    polygonOffset: spot, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
/** The colors of a muscle's two ends, on or off. */
export const showEnds = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uEnds.value = by; };
/** The fat under the skin shows once the skin is opened: closed, its thin edge is skin. */
export const showFat = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uFat.value = by; };
/** Drawn, or not at all. */
export const show = (m: THREE.ShaderMaterial, on: boolean) => { m.visible = on; };
export const showInside = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uInside.value = by; };
/** Only the body's outline, faint, round a muscle looked at by itself. */
/** `bare`: skin, which isn't drawn under a cloth. */
export const outline = (bare: boolean) => new THREE.ShaderMaterial({
  uniforms: { ...arms, ...cloths, uHow: { value: 1 }, uBare: { value: bare ? 1 : 0 } },
  vertexShader: `${REACH} varying vec3 vN; varying vec3 vV; varying vec3 vP; void main() { vP = position; vec3 p = position, n = normal; reach(p, n); vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalMatrix * n; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float uHow; uniform float uBare; uniform vec3 uHips; uniform vec3 uChest;
    void main() {
      if (uBare > 0.5 && ((vP.y > uHips.x && vP.y < uHips.y - 0.009 && abs(vP.x) < uHips.z + 0.007) || (vP.y > uChest.x && vP.y < uChest.y && abs(vP.x) < uChest.z && vP.z > 0.0))) discard;
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
      gl_FragColor = vec4(vec3(0.16, 0.42, 0.52) * rim * 0.5 * uHow, 1.0);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
});
export const glow = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uGlow.value = by; };

/** What's behind the body once the student has zoomed in: a dark, quiet space in place of the room. It covers everything drawn before it, and resets the depth so nothing of the room shows through. */
export const backdrop = () => new THREE.ShaderMaterial({
  uniforms: { uIn: { value: 0 } },
  vertexShader: "varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.99999, 1.0); }",
  fragmentShader: `varying vec2 vAt; uniform float uIn;
    void main() {
      float d = length(vAt * vec2(0.8, 1.0) - vec2(-0.2, 0.05));
      gl_FragColor = vec4(mix(vec3(0.012, 0.027, 0.038), vec3(0.0015, 0.003, 0.006), smoothstep(0.0, 1.25, d)), uIn);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, toneMapped: false,
});
export const fade = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uIn.value = by; };
/** How one piece takes part in a movement. */
export function setPart(m: THREE.ShaderMaterial, id: string, motion: Motion | null) {
  const of = (i: number) => { const t = motion?.turns[i]; return t?.whole?.includes(id) ? 1 : t?.none?.includes(id) ? 0 : -1; };
  (m.uniforms.uMoves.value as THREE.Vector2).set(of(0), of(1));
}
/** Folded all the way and out of the way, 0 to 1. */
export const goAway = (m: THREE.ShaderMaterial, by: number) => { m.uniforms.uGone.value = by; };
/** Quieter than what's being looked at; and pointed at. Eased: call it every frame. */
export function attend(m: THREE.ShaderMaterial, dim: number, lit: number, k: number) {
  m.uniforms.uDim.value += (dim - m.uniforms.uDim.value) * k;
  m.uniforms.uLit.value += (lit - m.uniforms.uLit.value) * k;
}
