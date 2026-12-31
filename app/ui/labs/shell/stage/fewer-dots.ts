import type { DepthOfFieldEffect, EffectComposer } from "postprocessing";
import * as THREE from "three";
import { Motion } from "./motion";

// Most of a frame goes on working out the color of each dot, many times over.
// So the lab is drawn with fewer dots, shifted by a part of a dot each frame,
// and the full-size picture is built up from the frames before, as most new
// games do. That also smooths the edges: the lab itself needs no extra
// samples. What it costs and how it looks: docs/review/fewer-dots.md.

/** The share of the dots drawn, each way. */
export const SHARE = 0.75;
/** Labels and scales are read this much finer than their size on the smaller picture asks for (steps of half). */
const FINER = -1;

/**
 * `?dots=all` in the address draws every dot, as before: to compare, or for a
 * computer that has trouble with it. A test page can switch it while a lab runs.
 */
let all: boolean | null = null;
const watching = new Set<() => void>();
export const allDots = () => (all ??= typeof window !== "undefined" && new URLSearchParams(window.location.search).get("dots") === "all");
export function setAllDots(on: boolean) {
  all = on;
  watching.forEach((f) => f());
}
export function watchDots(f: () => void) {
  watching.add(f);
  return () => void watching.delete(f);
}

/** Whether this browser can keep the finer pictures this needs. If not, every dot is drawn. */
export function canBuild(gl: THREE.WebGLRenderer) {
  // A headset's browser draws in tiles, and doesn't keep pictures between them as this needs.
  if (typeof navigator !== "undefined" && /OculusBrowser/.test(navigator.userAgent)) return false;
  return gl.extensions.has("EXT_color_buffer_float") || gl.extensions.has("EXT_color_buffer_half_float");
}

/** One number of a sequence that fills the space between 0 and 1 evenly, however long it runs. */
export function evenly(i: number, base: number) {
  let share = 1;
  let sum = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    share /= base;
    sum += share * (n % base);
  }
  return sum;
}
/** Frames until the shifts repeat: enough for about eight in each full-size dot. */
export const STEPS = Math.ceil(8 / SHARE ** 2);
/** This frame's shift, as a part of a dot: right and down. */
export const shift = (frame: number): [number, number] => [evenly((frame % STEPS) + 1, 2) - 0.5, evenly((frame % STEPS) + 1, 3) - 0.5];

const vertexShader = `
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

export const BUILD = `
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
uniform sampler2D drawn;
uniform sampler2D before;
uniform sampler2D depth;
uniform sampler2D motion;
uniform vec2 small;
uniform vec2 full;
uniform vec2 moved;
uniform mat4 back;
uniform vec2 range;
uniform bool first;

// Brightness apart from color: what's out of date shows first in the brightness.
vec3 apart(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 together(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
float away(float d) { return range.x * range.y / (range.y - d * (range.y - range.x)); }

// The last picture between its dots, a little sharper than it is, as it's read again
// every frame while the view turns (a cubic curve, in five reads).
vec3 sharply(vec2 at) {
  vec2 p = at * full;
  vec2 c = floor(p - 0.5) + 0.5;
  vec2 f = p - c;
  vec2 w0 = f * (-0.75 + f * (1.5 - 0.75 * f));
  vec2 w1 = 1.0 + f * f * (-2.25 + 1.25 * f);
  vec2 w2 = f * (0.75 + f * (1.5 - 1.25 * f));
  vec2 w3 = f * f * (-0.75 + 0.75 * f);
  vec2 w12 = w1 + w2;
  vec2 a = (c - 1.0) / full;
  vec2 b = (c + w2 / w12) / full;
  vec2 d = (c + 2.0) / full;
  vec4 s = vec4(texture(before, vec2(b.x, a.y)).rgb, 1.0) * (w12.x * w0.y)
    + vec4(texture(before, vec2(a.x, b.y)).rgb, 1.0) * (w0.x * w12.y)
    + vec4(texture(before, b).rgb, 1.0) * (w12.x * w12.y)
    + vec4(texture(before, vec2(d.x, b.y)).rgb, 1.0) * (w3.x * w12.y)
    + vec4(texture(before, vec2(b.x, d.y)).rgb, 1.0) * (w12.x * w3.y);
  return clamp(s.rgb / s.a, 0.0, 1.0);
}

void main() {
  // This dot's place among the dots drawn, which are shifted.
  vec2 at = uv * small + moved;
  ivec2 mid = ivec2(floor(at));
  ivec2 top = ivec2(small) - 1;
  vec3 sum = vec3(0.0);
  vec3 wide = vec3(0.0);
  vec3 squares = vec3(0.0);
  vec3 lo = vec3(9.0);
  vec3 hi = vec3(-9.0);
  float weight = 0.0;
  float nearest = 0.0;
  float close = 1.0;
  float here = 1e6;
  vec4 itself = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(mid + ivec2(x, y), ivec2(0), top);
    vec3 c = apart(texelFetch(drawn, q, 0).rgb);
    vec2 d = (vec2(mid + ivec2(x, y)) + 0.5 - at) * full / small;
    float w = exp(-2.2 * dot(d, d));
    sum += c * w;
    weight += w;
    nearest = max(nearest, w);
    wide += c;
    squares += c * c;
    lo = min(lo, c);
    hi = max(hi, c);
    float z = texelFetch(depth, q, 0).r;
    close = min(close, z);
    float off = away(z);
    // What moves by itself, or is glass, unless something solid is in front of it.
    vec4 m = texelFetch(motion, q, 0);
    bool its = m.a > 0.0 && m.z < off * 1.02 + 0.03;
    if (its) off = m.z;
    if (off < here) { here = off; itself = its ? m : vec4(0.0); }
  }
  vec3 fresh = sum / max(weight, 1e-4);

  // Where it was a frame ago: things that move by themselves say so; the rest moves with the view.
  vec4 was = back * vec4(uv * 2.0 - 1.0, close * 2.0 - 1.0, 1.0);
  vec2 from = was.xy / was.w * 0.5 + 0.5;
  float then = was.w * here;
  // Glass also shows what moves behind it.
  float travel = length((from - uv) * full);
  if (itself.a > 0.0) { from = uv + itself.xy; then = itself.a; }
  if (first || any(lessThan(from, vec2(0.0))) || any(greaterThan(from, vec2(1.0)))) {
    color = vec4(together(fresh), here);
    return;
  }

  vec3 old = apart(sharply(from));
  float far = texture(before, from).a;
  wide /= 9.0;
  vec3 spread = sqrt(max(squares / 9.0 - wide * wide, 0.0));
  float moving = smoothstep(0.02, 0.6, max(travel, length((from - uv) * full)));
  // Nothing far outside the colors round it now can still be right. With nothing moving
  // there's more room: a fine line can fall between the dots drawn this time.
  vec3 room = 0.5 * (hi - lo) + 0.004;
  vec3 low = mix(lo - room, max(lo, wide - 1.5 * spread) - 0.004, moving);
  vec3 high = mix(hi + room, min(hi, wide + 1.5 * spread) + 0.004, moving);
  vec3 kept = clamp(old, low, high);
  float wrong = smoothstep(0.02, 0.25, length(kept - old));
  // It has just come into view from behind something nearer.
  float shown = smoothstep(0.04, 0.12, (then - far) / then);
  float keep = nearest * mix(0.1, 0.35, moving);
  float take = clamp(max(keep, max(0.5 * wrong * moving, shown)), 0.01, 1.0);
  color = vec4(together(mix(kept, mix(fresh, wide, 0.25 * shown), take)), here);
}`;

export const SHOW = `
precision highp float;
precision highp sampler2D;
out vec4 color;
uniform sampler2D built;
uniform float edge;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(built, 0) - 1;
  vec3 c = texelFetch(built, at, 0).rgb;
  vec3 a = texelFetch(built, min(at + ivec2(1, 0), top), 0).rgb;
  vec3 b = texelFetch(built, max(at - ivec2(1, 0), ivec2(0)), 0).rgb;
  vec3 d = texelFetch(built, min(at + ivec2(0, 1), top), 0).rgb;
  vec3 e = texelFetch(built, max(at - ivec2(0, 1), ivec2(0)), 0).rgb;
  // A little crisper, never past the colors round it: no bright or dark rims.
  vec3 lo = min(c, min(min(a, b), min(d, e)));
  vec3 hi = max(c, max(max(a, b), max(d, e)));
  color = vec4(clamp(c + edge * (4.0 * c - a - b - d - e), lo, hi), 1.0);
}`;

const CRISP = 0.3;

/** Reads the pictures on things (labels, scales, the screen) finer, where a material asks for it. */
const READ = "texture2D( map, vMapUv )";
const FINER_READ = `\n#ifdef FEWER_DOTS\n\ttexture2D( map, vMapUv, ${FINER.toFixed(1)} )\n#else\n\t${READ}\n#endif\n`;
if (THREE.ShaderChunk.map_fragment.includes(READ)) THREE.ShaderChunk.map_fragment = THREE.ShaderChunk.map_fragment.replace(READ, FINER_READ);

type Mapped = THREE.Material & { map?: THREE.Texture | null };
/** Turns that on or off for everything in the lab that has a picture on it. Cheap when nothing has changed. */
export function readFiner(scene: THREE.Object3D, on: boolean) {
  scene.traverse((o) => {
    const material = (o as THREE.Mesh).material;
    if (!material) return;
    for (const m of (Array.isArray(material) ? material : [material]) as Mapped[]) {
      if (!m.map || "FEWER_DOTS" in (m.defines ?? {}) === on) continue;
      const defines: Record<string, unknown> = { ...m.defines };
      if (on) defines.FEWER_DOTS = "";
      else delete defines.FEWER_DOTS;
      m.defines = defines as THREE.Material["defines"];
      m.needsUpdate = true;
    }
  });
}

const sharpFocus = (composer: EffectComposer): DepthOfFieldEffect | null => {
  for (const p of composer.passes)
    for (const e of (p as unknown as { effects?: object[] }).effects ?? []) if ("bokehScale" in e) return e as DepthOfFieldEffect;
  return null;
};

type StandIn = { instead: THREE.WebGLRenderTarget | null };
const standIns = new WeakMap<THREE.WebGLRenderer, StandIn>();
/** Lets a picture stand in for the screen for a while. It stays in place: others wrap the same function (glass-limit.ts). */
function standInFor(gl: THREE.WebGLRenderer): StandIn {
  const known = standIns.get(gl);
  if (known) return known;
  const s: StandIn = { instead: null };
  standIns.set(gl, s);
  const set = gl.setRenderTarget;
  gl.setRenderTarget = function (target, ...rest) {
    return set.call(this, target ?? s.instead, ...rest);
  };
  return s;
}

/**
 * Has the composer draw fewer dots, and builds the full-size picture from its
 * frames. Returns what undoes it.
 */
export function fewerDots(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: () => THREE.PerspectiveCamera, composer: EffectComposer) {
  const flat = new THREE.Camera();
  const geometry = new THREE.BufferGeometry();
  geometry.setDrawRange(0, 3);
  const material = (fragmentShader: string, uniforms: Record<string, unknown>) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    });
  const build = material(BUILD, {
    drawn: null,
    before: null,
    depth: null,
    motion: null,
    small: new THREE.Vector2(),
    full: new THREE.Vector2(),
    moved: new THREE.Vector2(),
    back: new THREE.Matrix4(),
    range: new THREE.Vector2(),
    first: true,
  });
  const show = material(SHOW, { built: null, edge: CRISP });
  const mesh = new THREE.Mesh(geometry, build);
  mesh.frustumCulled = false;
  const picture = (type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  // Stands in for the screen: three.js finishes the colors for it as it does there.
  const drawn = picture(THREE.UnsignedByteType);
  drawn.texture.colorSpace = THREE.SRGBColorSpace;
  (drawn as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  let [next, last] = [picture(THREE.HalfFloatType), picture(THREE.HalfFloatType)];
  const motion = new Motion();

  const size = new THREE.Vector2();
  const view = new THREE.Matrix4();
  const viewWas = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  let frame = 0;
  let first = true;
  let blur: { effect: DepthOfFieldEffect; was: number } | null = null;

  /** The composer's pictures, at a share of the screen's size. It makes them full size itself when the window changes. */
  const fit = (w: number, h: number) => {
    const { inputBuffer, outputBuffer } = composer;
    const depthCopy = (composer as unknown as { depthRenderTarget: THREE.WebGLRenderTarget | null }).depthRenderTarget;
    if (inputBuffer.width === w && inputBuffer.height === h && (!depthCopy || (depthCopy.width === w && depthCopy.height === h))) return;
    inputBuffer.setSize(w, h);
    outputBuffer.setSize(w, h);
    depthCopy?.setSize(w, h);
    for (const p of composer.passes) p.setSize(w, h);
    first = true;
  };

  const screen = standInFor(gl);
  const render = composer.render;
  composer.render = function (dt?: number) {
    const cam = camera();
    gl.getDrawingBufferSize(size);
    const w = Math.max(1, Math.round(size.x * SHARE));
    const h = Math.max(1, Math.round(size.y * SHARE));
    fit(w, h);
    if (drawn.width !== w || drawn.height !== h) {
      drawn.setSize(w, h);
      motion.target.setSize(w, h);
    }
    if (next.width !== size.x || next.height !== size.y) {
      next.setSize(size.x, size.y);
      last.setSize(size.x, size.y);
      first = true;
    }
    // The blur is measured in dots: as wide on the screen as with all of them.
    const effect = sharpFocus(composer);
    if (effect && blur?.effect !== effect) {
      blur = { effect, was: effect.bokehScale };
      effect.bokehScale = blur.was * SHARE;
    }
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frame += 1;
    const [right, down] = shift(frame);
    cam.setViewOffset(w, h, right, down, w, h);
    screen.instead = drawn;
    try {
      render.call(this, dt);
      motion.draw(gl, scene, cam, view, viewWas);
    } finally {
      screen.instead = null;
      cam.clearViewOffset();
    }

    const u = build.uniforms;
    u.drawn.value = drawn.texture;
    u.before.value = last.texture;
    u.depth.value = composer.inputBuffer.depthTexture;
    u.motion.value = motion.target.texture;
    u.small.value.set(w, h);
    u.full.value.copy(size);
    // The view moved right and down, so everything on it moved left and up.
    u.moved.value.set(-right, down);
    u.back.value.multiplyMatrices(viewWas, inverse.copy(view).invert());
    u.range.value.set(cam.near, cam.far);
    u.first.value = first;
    show.uniforms.built.value = next.texture;
    const { autoClear } = gl;
    gl.autoClear = false;
    mesh.material = build;
    gl.setRenderTarget(next);
    gl.render(mesh, flat);
    mesh.material = show;
    gl.setRenderTarget(null);
    gl.render(mesh, flat);
    gl.autoClear = autoClear;
    [next, last] = [last, next];
    viewWas.copy(view);
    first = false;
  };

  return () => {
    composer.render = render;
    if (blur) blur.effect.bokehScale = blur.was;
    readFiner(scene, false);
    for (const t of [drawn, next, last]) t.dispose();
    for (const m of [build, show]) m.dispose();
    geometry.dispose();
    motion.dispose();
    // Its pictures at their own size again.
    gl.getDrawingBufferSize(size);
    fit(size.x, size.y);
  };
}
