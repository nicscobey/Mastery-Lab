import * as THREE from "three";

// The gloves and sleeves in the hologram labs' dark room. They're close to
// the eye, so they cover a lot of the screen, and working out the light on
// each of their pixels took about a tenth of every picture. Here it's worked
// out at the corners of the shape and blended across it: these are smooth,
// matte and dimly lit, so it looks the same (docs/labs/hologram-table.md).

/**
 * What the lab's surroundings (the lighting picture, at the dark room's
 * brightness) light a white, matte thing with, by which way it faces: measured
 * from MeshStandardMaterial in that room. Measure it again if the room's light
 * changes (HOLOGRAM_PLACE's `light`, or LabStage's Environment).
 */
const SURROUNDINGS = /* glsl */ `
vec3 surroundings(vec3 n) {
  return max(vec3(0.0),
    vec3(0.1596, 0.1319, 0.0971)
    + vec3(0.1289, 0.1086, 0.0848) * n.x
    + vec3(-0.0010, -0.0085, -0.0128) * n.y
    + vec3(0.0686, 0.0556, 0.0447) * n.z
    + vec3(0.0401, 0.0304, 0.0181) * n.x * n.y
    + vec3(0.0562, 0.0448, 0.0289) * n.y * n.z
    + vec3(0.0643, 0.0607, 0.0572) * n.z * n.x
    + vec3(-0.0080, -0.0097, -0.0134) * (n.y * n.y - 1.0 / 3.0)
    + vec3(0.0072, 0.0071, 0.0073) * (n.x * n.x - n.z * n.z));
}`;

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <lights_pars_begin>
uniform vec3 uColor;
uniform float uRoughness;
/** How much of the surroundings it mirrors, besides its own color. */
uniform float uSheen;
// centroid: never carried on past the shape's edge, which left dark specks there.
centroid varying vec3 vLit;
varying vec3 vSeen;
${SURROUNDINGS}
// The same soft highlight as MeshStandardMaterial's.
vec3 lit(IncidentLight light, vec3 n, vec3 toEye) {
  float nl = saturate(dot(n, light.direction));
  vec3 h = normalize(light.direction + toEye);
  float nv = saturate(dot(n, toEye));
  float nh = saturate(dot(n, h));
  float a2 = pow4(uRoughness);
  float d = RECIPROCAL_PI * a2 / pow2(nh * nh * (a2 - 1.0) + 1.0);
  float v = 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-6);
  float f = 0.04 + 0.96 * pow(1.0 - saturate(dot(toEye, h)), 5.0);
  return light.color * nl * (uColor * RECIPROCAL_PI + d * v * f);
}
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vSeen = -mvPosition.xyz;
  vec3 n = normalize(transformedNormal);
  vec3 toEye = normalize(-mvPosition.xyz);
  vec3 world = normalize((vec4(n, 0.0) * viewMatrix).xyz);
  vLit = surroundings(world) * (uColor + uSheen) + ambientLightColor * uColor * RECIPROCAL_PI;
  IncidentLight light;
  #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      getDirectionalLightInfo(directionalLights[i], light);
      vLit += lit(light, n, toEye);
    }
  #endif
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      getPointLightInfo(pointLights[i], mvPosition.xyz, light);
      vLit += lit(light, n, toEye);
    }
  #endif
  #if NUM_HEMI_LIGHTS > 0
    for (int i = 0; i < NUM_HEMI_LIGHTS; i++) vLit += getHemisphereLightIrradiance(hemisphereLights[i], n) * uColor * RECIPROCAL_PI;
  #endif
}`;

/** `pixel` sets `alpha`, or discards; `vSeen` is the way from there to the eye, seen by the camera (z: how deep it is). */
export function dimMaterial(look: { color: string; roughness: number; sheen: number }, uniforms: Record<string, THREE.IUniform>, pars: string, pixel: string, options: THREE.ShaderMaterialParameters = {}) {
  return new THREE.ShaderMaterial({
    ...options,
    lights: true,
    // The lab's own uniforms are shared, not copied: they change as the hands move.
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uColor: { value: new THREE.Color(look.color) }, uRoughness: { value: look.roughness }, uSheen: { value: look.sheen }, ...uniforms },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
centroid varying vec3 vLit;
varying vec3 vSeen;
${pars}
void main() {
  float alpha = 1.0;
  ${pixel}
  gl_FragColor = vec4(vLit, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
