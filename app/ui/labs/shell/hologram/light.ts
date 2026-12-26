import { useEffect, useState } from "react";
import * as THREE from "three";

// What a hologram is made of. Everything here is unlit light: its glow is in
// the material itself (a bright rim, a soft edge), so it looks the same on
// every graphics setting, with no extra lights and no glow pass over the
// screen. Nothing casts or catches a shadow.

export const HOLO = { light: "#5fdcff", deep: "#1479c9", pale: "#d8f6ff", gold: "#ffc24a" };

/** Every hologram's clock and power (0 off, 1 on), set once a frame by the table. */
export const holoClock = { uTime: { value: 0 }, uPower: { value: 0 } };

const PRELUDE = "uniform float uTime;\nuniform float uPower;\n";
const FINISH = "#include <tonemapping_fragment>\n#include <colorspace_fragment>\n";

type Uniforms = Record<string, { value: unknown }>;

/** Light that adds to what's behind it. */
export function beamMaterial(vertexBody: string, fragment: string, uniforms: Uniforms = {}, side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...holoClock, ...uniforms },
    vertexShader: `varying vec2 vUv;\nvarying vec3 vPos;\nvarying vec3 vN;\nvarying vec3 vV;\n${PRELUDE}
      void main() {
        vUv = uv; vPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        ${vertexBody}
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vUv;\nvarying vec3 vPos;\nvarying vec3 vN;\nvarying vec3 vV;\n${PRELUDE}${fragment.replace("//finish", FINISH)}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
    toneMapped: false,
  });
  // Both sides in one go: they only add up, so their order doesn't matter.
  m.forceSinglePass = true;
  return m;
}

/**
 * A ball of light for an InstancedMesh, colored by instance: solid enough to
 * count and to hide what's behind it, bright at its rim, with faint scan
 * lines. `sign`: + or − on its face, always toward the student, so color is
 * never the only sign.
 */
export function ballMaterial(sign: "+" | "−" | null) {
  return new THREE.ShaderMaterial({
    uniforms: { ...holoClock },
    vertexShader: `varying vec3 vN;\nvarying vec3 vV;\nvarying vec3 vColor;\nvarying float vY;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec4 world = m * vec4(position, 1.0);
        vec4 mv = viewMatrix * world;
        vN = normalize(mat3(viewMatrix) * mat3(m) * normal);
        vV = normalize(-mv.xyz);
        vY = world.y;
        vColor = instanceColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vN;\nvarying vec3 vV;\nvarying vec3 vColor;\nvarying float vY;\n${PRELUDE}
      void main() {
        vec3 n = normalize(vN);
        float facing = clamp(dot(n, normalize(vV)), 0.0, 1.0);
        float rim = pow(1.0 - facing, 2.2);
        vec3 c = vColor * (0.5 + 0.3 * n.y + 0.25 * facing);
        c += (vColor * 0.9 + vec3(0.12, 0.3, 0.38)) * rim;
        c *= 0.93 + 0.07 * sin(vY * 1500.0 - uTime * 5.0);
        ${
          sign
            ? `// Measured round the point of the ball that faces the student.
        vec3 v = normalize(vV);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), v));
        vec2 s = abs(vec2(dot(n, right), dot(n, cross(v, right))));
        float w = 0.05;
        float bar = (1.0 - smoothstep(0.5, 0.5 + w, s.x)) * (1.0 - smoothstep(0.12, 0.12 + w, s.y));
        ${sign === "+" ? "bar = max(bar, (1.0 - smoothstep(0.5, 0.5 + w, s.y)) * (1.0 - smoothstep(0.12, 0.12 + w, s.x)));" : ""}
        c = mix(c, vec3(1.0), bar);`
            : ""
        }
        gl_FragColor = vec4(c * uPower, 1.0);
        ${FINISH}
      }`,
    toneMapped: false,
  });
}

/** A see-through ball seen by its edge and a faint globe grid (a shell's reach, a place to drop something). */
export const globeMaterial = (color: string, strength: number) =>
  beamMaterial(
    "",
    `uniform vec3 uColor;\nuniform float uStrength;
    void main() {
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
      vec2 g = abs(fract(vUv * vec2(24.0, 12.0)) - 0.5);
      vec2 w = fwidth(vUv * vec2(24.0, 12.0));
      float line = max(1.0 - smoothstep(0.0, w.x * 1.2, 0.5 - g.x), 1.0 - smoothstep(0.0, w.y * 1.2, 0.5 - g.y));
      gl_FragColor = vec4(uColor * (rim * 0.75 + line * 0.16) * uStrength * uPower, 1.0);
      //finish
    }`,
    { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
  );

/** A flat band (a ring's glow): brightest along its middle. Drawn on a ringGeometry with `inner` and `outer`. */
export const haloMaterial = (color: string, inner: number, outer: number, strength = 1) =>
  beamMaterial(
    "",
    `uniform vec3 uColor;\nuniform vec2 uBand;\nuniform float uStrength;
    void main() {
      float t = abs((length(vPos.xy) - uBand.x) / (uBand.y - uBand.x) * 2.0 - 1.0);
      float soft = pow(1.0 - t, 2.0) * 0.4;
      float core = 1.0 - smoothstep(0.05, 0.16, t);
      gl_FragColor = vec4(uColor * (soft + core) * uStrength * uPower, 1.0);
      //finish
    }`,
    { uColor: { value: new THREE.Color(color) }, uBand: { value: new THREE.Vector2(inner, outer) }, uStrength: { value: strength } },
    THREE.DoubleSide,
  );

/** Sets one of a hologram material's numbers, as it's drawn. */
export function setLight(m: THREE.ShaderMaterial, name: string, value: number) {
  m.uniforms[name].value = value;
}

/** Makes something once for a component, and frees its graphics memory when the component goes. */
export function useMade<T extends Record<string, { dispose: () => void }>>(make: () => T): T {
  const [made] = useState(make);
  useEffect(() => () => Object.values(made).forEach((m) => m.dispose()), [made]);
  return made;
}
