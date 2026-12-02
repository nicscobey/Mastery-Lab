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
// sorting. Geometry needs three attributes besides position and normal:
//   color    fur color (vertex colors)
//   furLen   fur length, meters (0: bare, like the nose or lips)
//   furFlow  the way the fur lies, as a direction in the part's space

export const SHELLS: Record<Quality, number> = { high: 18, medium: 12, low: 6 };
/** Strands per meter. */
const DENSITY = 820;

const VERTEX_HEAD = /* glsl */ `
attribute float furLen;
attribute vec3 furFlow;
uniform float furShells;
varying vec3 vFurPos;
varying float vFurLayer;
varying float vFurLen;
`;

const VERTEX_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
#ifdef FUR_SHELL
  float furLayer = ( float( gl_InstanceID ) + 1.0 ) / furShells;
#else
  float furLayer = 0.0;
#endif
vFurLayer = furLayer;
vFurPos = position;
vFurLen = furLen;
transformed += objectNormal * furLen * furLayer + furFlow * furLen * furLayer * furLayer;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float furDensity;
varying vec3 vFurPos;
varying float vFurLayer;
varying float vFurLen;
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
#else
  // The undercoat, seen between strands; bare skin (no fur) keeps its color.
  diffuseColor.rgb *= mix( 1.0, 0.66, smoothstep( 0.0, 0.004, vFurLen ) );
#endif
`;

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

export function useFurMaterials(quality: Quality): FurMaterials {
  const shells = SHELLS[quality];
  const materials = useMemo(() => ({ base: furMaterial(false, shells), shell: furMaterial(true, shells), shells }), [shells]);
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
      <instancedMesh ref={(m: THREE.InstancedMesh | null) => (share(m), bound(m))} key={fur.shells} args={[shellGeometry, fur.shell, fur.shells]} receiveShadow />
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
