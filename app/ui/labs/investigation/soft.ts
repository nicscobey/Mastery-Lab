import * as THREE from "three";

// Things with no hard edge: bubbles, clear with a bright rim, and a flame,
// brightest through its middle and gone at its sides and tip. No React.

const VERTEX = `
varying vec3 vN;
varying vec3 vSeen;
varying float vUp;
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
    n = mat3(instanceMatrix) * n;
  #endif
  vec4 seen = modelViewMatrix * p;
  vN = normalize(normalMatrix * n);
  vSeen = -seen.xyz;
  vUp = position.y;
  gl_Position = projectionMatrix * seen;
}`;

const soft = (uniforms: Record<string, THREE.IUniform>, body: string) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: `
varying vec3 vN;
varying vec3 vSeen;
varying float vUp;
uniform vec3 uColor;
uniform float uAlpha;
void main() {
  float facing = clamp(dot(normalize(vN), normalize(vSeen)), 0.0, 1.0);
  ${body}
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
  });

/** Clear in the middle, with a bright rim and a small shine up and to one side. */
export const bubbleMaterial = () =>
  soft(
    { uColor: { value: new THREE.Color("#ffffff") }, uAlpha: { value: 1 } },
    `float rim = pow(1.0 - facing, 1.6);
  float shine = pow(max(0.0, dot(normalize(vN), normalize(vec3(-0.35, 0.65, 0.7)))), 24.0);
  gl_FragColor = vec4(uColor, uAlpha * clamp(0.1 + 0.7 * rim + 0.8 * shine, 0.0, 1.0));`,
  );

/** The flame's height, before it's scaled. An alpha over 1 makes more of it solid, so a bright wall behind can't wash its color out. */
const TALL = 0.09;
export const flameMaterial = (color: string, alpha: number) =>
  soft(
    { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha } },
    `float up = clamp(vUp / ${TALL.toFixed(2)}, 0.0, 1.0);
  float body = pow(facing, 1.7) * (1.0 - smoothstep(0.55, 1.0, up)) * smoothstep(0.0, 0.06, up);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.25 * pow(facing, 6.0)), min(1.0, uAlpha * body));`,
  );
