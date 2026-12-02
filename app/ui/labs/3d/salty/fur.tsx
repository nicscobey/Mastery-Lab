"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Quality } from "../quality";

// Shell fur. A furry part is drawn as its skin (the undercoat, darker) plus a
// stack of shells, each a copy of the skin pushed out along the normal. On
// every shell, a 3D cell pattern decides where a strand passes through: each
// cell holds one strand, with its own length, that tapers to a point. Seen
// together, the shells read as soft, dense fur with fuzzy silhouettes.
//
// The shells are one instanced draw (the instance number is the shell), and
// their edges use alpha-to-coverage, so the strands are antialiased without
// sorting.
//
// "Plush" is the lighter alternative: no shells, one surface. The skin is
// pushed out by part of the fur's length (so he keeps his fluffy volume: ruffs,
// cheeks), shaded velvety (sheen at the edges), with a fine brushed texture
// that runs the way the fur lies, like a stylized animated character's. One
// draw per part instead of one plus a dozen-odd shells over it. Geometry needs three attributes besides position and normal:
//   color    fur color (vertex colors)
//   furLen   fur length, meters (0: bare, like the nose or lips)
//   furFlow  the way the fur lies, as a direction in the part's space

export const SHELLS: Record<Quality, number> = { high: 18, medium: 12, low: 6 };
/** Strand fur (shells), or plush (one smooth, velvety surface: much cheaper). */
export type FurStyle = "strands" | "plush";
/** Plush: how much of the fur's length the surface is pushed out by. */
const PLUSH_VOLUME = 0.6;
/** Plush: width of the tufts long fur gathers into (meters, as a GLSL float). */
const TUFT_WIDTH = "0.022";
/** Plush: brushed-texture fibers per meter (across them). */
const PLUSH_DENSITY = 1500;
/** Strands per meter. */
const DENSITY = 820;

const VERTEX_HEAD = /* glsl */ `
attribute float furLen;
attribute vec3 furFlow;
uniform float furShells;
varying vec3 vFurPos;
varying float vFurLayer;
varying float vFurLen;
varying vec3 vFurFlow;
varying float vFurTooth;
`;

const VERTEX_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
#ifdef FUR_SHELL
  float furLayer = ( float( gl_InstanceID ) + 1.0 ) / furShells;
#elif defined( FUR_PLUSH )
  float furLayer = ${PLUSH_VOLUME.toFixed(2)};
#else
  float furLayer = 0.0;
#endif
vFurLayer = furLayer;
vFurPos = position;
vFurLen = furLen;
vFurFlow = furFlow;
vFurTooth = 1.0;
#ifdef FUR_PLUSH
{
  // Long fur (ruffs, cheeks) gathers into pointed tufts swept the way it lies:
  // a sawtooth across the flow, raised at each point and pulled along it.
  // The rest-pose normal: on a skinned part (arms) the push is skinned with
  // the vertex afterwards, so it must be in the same (unskinned) space.
  #ifdef USE_SKINNING
    vec3 furN = normal;
  #else
    vec3 furN = objectNormal;
  #endif
  float k = length( furFlow );
  float tufty = smoothstep( 0.014, 0.02, furLen ) * step( 0.001, k );
  vec3 side = k > 0.001 ? normalize( cross( furN, furFlow / k ) ) : vec3( 0.0 );
  float tooth = 1.0 - abs( fract( dot( position, side ) / ${TUFT_WIDTH} ) - 0.5 ) * 2.0;
  tooth = mix( 1.0, tooth * tooth, tufty );
  vFurTooth = tooth;
  transformed += furN * furLen * mix( furLayer, 0.15 + 0.75 * tooth, tufty ) + furFlow * furLen * mix( furLayer * furLayer, 1.3 * tooth, tufty );
}
#else
transformed += objectNormal * furLen * furLayer + furFlow * furLen * furLayer * furLayer;
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float furDensity;
varying vec3 vFurPos;
varying float vFurLayer;
varying float vFurLen;
varying vec3 vFurFlow;
vec3 furHash( vec3 p ) {
  p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.xxy + p.yxx ) * p.zyx );
}
`;

const FRAGMENT_FUR = /* glsl */ `
#ifdef FUR_SHELL
{
  if ( vFurLen < 0.0004 ) discard;
  vec3 p = vFurPos * furDensity;
  vec3 cell = floor( p );
  vec3 f = p - cell;
  float d = 8.0;
  vec3 id = vec3( 0.0 );
  for ( int k = -1; k <= 1; k ++ ) for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) {
    vec3 o = vec3( float( i ), float( j ), float( k ) );
    vec3 h = furHash( cell + o );
    vec3 r = o + h - f;
    float dd = dot( r, r );
    if ( dd < d ) { d = dd; id = h; }
  }
  d = sqrt( d );
  float strand = 0.6 + 0.4 * id.x;
  float t = vFurLayer / strand;
  float radius = 0.7 * ( 1.0 - t * t );
  float w = fwidth( d ) * 0.8 + 0.015;
  diffuseColor.a = ( 1.0 - smoothstep( radius - w, radius + w, d ) ) * step( t, 1.0 );
  // Darker toward the roots, where less light gets in; each strand a little different.
  diffuseColor.rgb *= mix( 0.66, 1.0, smoothstep( 0.0, 0.85, vFurLayer ) ) * ( 0.92 + 0.14 * id.y );
}
#elif defined( FUR_PLUSH )
  // Darker in the fur's grain and between its clumps; bare skin (nose, lips)
  // keeps its color. Shade between tufts too, so they read as separate locks.
  diffuseColor.rgb *= mix( 1.0, furShade( vFurPos, vFurFlow ) * mix( 0.8, 1.0, vFurTooth ), smoothstep( 0.0, 0.003, vFurLen ) );
#else
  // The undercoat, seen between strands; bare skin (no fur) keeps its color.
  diffuseColor.rgb *= mix( 1.0, 0.66, smoothstep( 0.0, 0.004, vFurLen ) );
#endif
`;

const PLUSH_HEAD = /* glsl */ `
uniform float furDensity;
varying vec3 vFurPos;
varying float vFurLen;
varying vec3 vFurFlow;
varying float vFurTooth;
// Hash without sin() (stays stable at large coordinates on every GPU).
float furHash1( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}
float furNoise( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( furHash1( i ), furHash1( i + vec3( 1, 0, 0 ) ), f.x ), mix( furHash1( i + vec3( 0, 1, 0 ) ), furHash1( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( furHash1( i + vec3( 0, 0, 1 ) ), furHash1( i + vec3( 1, 0, 1 ) ), f.x ), mix( furHash1( i + vec3( 0, 1, 1 ) ), furHash1( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
    f.z );
}
// Fur texture at two scales, each noise squashed along the way the fur lies,
// so it streaks that way: fine fibers, and clumps of them (locks) that still
// read from across the bench. Each fades out as its streaks shrink toward a
// pixel (no shimmer): furFade is 1 while they're a few pixels wide.
float furFade( vec3 pos, float density ) {
  return 1.0 - smoothstep( 0.12, 0.4, length( fwidth( pos * density ) ) );
}
float furStreak( vec3 pos, vec3 flow, float density, float squash ) {
  vec3 q = pos * density;
  float k = length( flow );
  if ( k > 0.001 ) {
    vec3 f = flow / k;
    q -= f * dot( q, f ) * squash;
  }
  return 0.65 * furNoise( q ) + 0.35 * furNoise( q * 2.3 + 7.0 );
}
/** Clumps: about 5 per centimeter across the flow, long along it. */
const float FUR_CLUMPS = 0.2;
float furShade( vec3 pos, vec3 flow ) {
  float fine = furFade( pos, furDensity ) * ( 1.0 - furStreak( pos, flow, furDensity, 0.95 ) );
  float clump = furFade( pos, furDensity * FUR_CLUMPS ) * ( 1.0 - furStreak( pos + 3.7, flow, furDensity * FUR_CLUMPS, 0.92 ) );
  return 1.0 - 0.07 * fine - 0.12 * clump;
}
/** Height of the fur's surface relief (meters), for the bump. */
float furRelief( vec3 pos, vec3 flow ) {
  float fine = 0.00025 * furFade( pos, furDensity ) * furStreak( pos, flow, furDensity, 0.95 );
  float clump = 0.0006 * furFade( pos, furDensity * FUR_CLUMPS ) * furStreak( pos + 3.7, flow, furDensity * FUR_CLUMPS, 0.92 );
  return fine + clump;
}
`;

// After the normal is set up: tilt it by the grain (a bump map, computed).
const PLUSH_NORMAL = /* glsl */ `
#ifdef FUR_PLUSH
{
  // Fibers a fraction of a millimeter deep, clumps a little more (none on bare skin).
  float h = furRelief( vFurPos, vFurFlow ) * smoothstep( 0.0, 0.003, vFurLen );
  vec2 dh = vec2( dFdx( h ), dFdy( h ) );
  // As three.js's bump mapping (perturbNormalArb).
  vec3 vSigmaX = dFdx( - vViewPosition );
  vec3 vSigmaY = dFdy( - vViewPosition );
  vec3 vN = normal;
  vec3 R1 = cross( vSigmaY, vN );
  vec3 R2 = cross( vN, vSigmaX );
  float fDet = dot( vSigmaX, R1 ) * faceDirection;
  vec3 vGrad = sign( fDet ) * ( dh.x * R1 + dh.y * R2 );
  normal = normalize( abs( fDet ) * vN - vGrad );
}
#endif
`;

function plushMaterial() {
  // Velvety: soft sheen at grazing angles, almost no gloss.
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.82,
    specularIntensity: 0.25,
    sheen: 1,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color("#9aa3ae"),
  });
  m.defines = { FUR_PLUSH: "" };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.furShells = { value: 1 };
    shader.uniforms.furDensity = { value: PLUSH_DENSITY };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`).replace("#include <begin_vertex>", VERTEX_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PLUSH_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT_FUR}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${PLUSH_NORMAL}`);
  };
  m.customProgramCacheKey = () => "salty-fur-plush";
  return m;
}

function furMaterial(shell: boolean, shells: number) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.78,
    specularIntensity: 0.35,
    sheen: 0.8,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color("#8d97a3"),
  });
  if (shell) {
    m.alphaTest = 0.5;
    m.alphaToCoverage = true;
  }
  m.defines = shell ? { FUR_SHELL: "" } : {};
  m.onBeforeCompile = (shader) => {
    shader.uniforms.furShells = { value: shells };
    shader.uniforms.furDensity = { value: DENSITY };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`).replace("#include <begin_vertex>", VERTEX_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT_FUR}`);
  };
  m.customProgramCacheKey = () => `salty-fur-${shell ? shells : "base"}`;
  return m;
}

export type FurMaterials = { base: THREE.MeshPhysicalMaterial; shell: THREE.MeshPhysicalMaterial; shells: number };

/** With plush fur, `shells` is 0 and `base` is the plush surface. */
export function useFurMaterials(quality: Quality, style: FurStyle = "strands"): FurMaterials {
  const shells = style === "plush" ? 0 : SHELLS[quality];
  const materials = useMemo(
    () => (shells === 0 ? { base: plushMaterial(), shell: furMaterial(true, 1), shells } : { base: furMaterial(false, shells), shell: furMaterial(true, shells), shells }),
    [shells],
  );
  useEffect(
    () => () => {
      materials.base.dispose();
      materials.shell.dispose();
    },
    [materials],
  );
  return materials;
}

/**
 * A furry part: the skin casts shadows; the shells only receive them. `morph`
 * (expression weights) is shared by skin and shells, so they move together.
 */
export function FurMesh({
  geometry,
  shellGeometry = geometry,
  fur,
  shadow = true,
  morph,
}: {
  geometry: THREE.BufferGeometry;
  /** The furry part of the skin, if not all of it (see furryPart). */
  shellGeometry?: THREE.BufferGeometry;
  fur: FurMaterials;
  shadow?: boolean;
  morph?: number[];
}) {
  const share = (m: THREE.Mesh | null) => {
    if (m && morph) m.morphTargetInfluences = morph;
  };
  return (
    <>
      <mesh ref={share} geometry={geometry} material={fur.base} castShadow={shadow} receiveShadow />
      {fur.shells > 0 && (
        <instancedMesh ref={(m: THREE.InstancedMesh | null) => (share(m), bound(m))} key={fur.shells} args={[shellGeometry, fur.shell, fur.shells]} receiveShadow />
      )}
    </>
  );
}

/** Bounds for the shells: the skin's, plus the longest fur (so they're skipped when off screen). */
function bound(m: THREE.InstancedMesh | null) {
  if (!m) return;
  m.computeBoundingSphere();
  if (m.boundingSphere) m.boundingSphere.radius += 0.025;
}

/** Adds fur attributes to a geometry from functions of each vertex's position and normal. */
export function furAttributes(
  geometry: THREE.BufferGeometry,
  paint: (p: THREE.Vector3, n: THREE.Vector3) => { color: THREE.Color; length: number; flow: THREE.Vector3 },
) {
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const lengths = new Float32Array(count);
  const flows = new Float32Array(count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i += 1) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const { color, length, flow } = paint(p, n);
    colors.set([color.r, color.g, color.b], i * 3);
    lengths[i] = length;
    flows.set([flow.x, flow.y, flow.z], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("furLen", new THREE.BufferAttribute(lengths, 1));
  geometry.setAttribute("furFlow", new THREE.BufferAttribute(flows, 3));
  return geometry;
}

/**
 * The same skin with only its furry triangles (any corner with fur): shells
 * over bare or covered skin (under clothes) would only cost fill rate.
 */
export function furryPart(geometry: THREE.BufferGeometry, min = 0.0004) {
  const len = geometry.getAttribute("furLen");
  const index = geometry.getIndex();
  if (!index) return geometry;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    if (Math.max(len.getX(a), len.getX(b), len.getX(c)) > min) kept.push(a, b, c);
  }
  const part = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) part.setAttribute(name, attr);
  part.setIndex(kept);
  part.computeBoundingSphere();
  return part;
}
