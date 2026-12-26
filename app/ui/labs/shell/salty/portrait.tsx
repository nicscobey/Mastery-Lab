"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { SALTY_LAYER, type PortraitPose } from "./salty";

// Salty's live portrait in the dialogue panel. Every other frame, after the
// lab is drawn, a second camera in front of his face renders just Salty (his own
// layer) over a soft studio backdrop into an antialiased target, which is
// then drawn into the panel's portrait slot (a transparent hole in the
// panel) every frame, since the lab's own drawing covers it. Drawing him
// again is costly, and half as often looks the same at this size. So he's seen talking and reacting even from the close-up views.
// In the portrait he faces the viewer with his own gentle head movement,
// whatever he's doing in the room (see PortraitPose).

/** Runs after the main render (the effect composer renders at priority 1). */
export const PORTRAIT_PRIORITY = 2;

export function Portrait({ slot, head }: { slot: React.RefObject<HTMLElement | null>; head: React.RefObject<PortraitPose | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const parts = useMemo(() => {
    const camera = new THREE.PerspectiveCamera(20, 1, 0.05, 5);
    camera.layers.set(SALTY_LAYER);
    // Soft key and rim light, seen only by this camera.
    const key = new THREE.DirectionalLight("#fff6ec", 0.9);
    key.layers.set(SALTY_LAYER);
    const rim = new THREE.DirectionalLight("#cfe2ff", 0.9);
    rim.layers.set(SALTY_LAYER);
    const target = new THREE.WebGLRenderTarget(2, 2, { samples: 4, type: THREE.HalfFloatType });
    // Backdrop: a vertical gradient in the panel's slate blue.
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { top: { value: new THREE.Color("#c9d6e4") }, bottom: { value: new THREE.Color("#7f93ab") } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader:
          "uniform vec3 top; uniform vec3 bottom; varying vec2 vUv; void main() { float r = distance(vUv, vec2(0.5, 0.62)); gl_FragColor = vec4(mix(bottom, top, smoothstep(0.0, 1.0, vUv.y)) * (1.0 - 0.35 * r * r), 1.0); }",
        depthWrite: false,
        depthTest: false,
      }),
    );
    const backdropScene = new THREE.Scene();
    backdropScene.add(backdrop);
    // Shows the target on screen (tone mapped and converted to sRGB as it's drawn).
    // Rounded corners: outside them it draws the white of the portrait's frame.
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: target.texture }, size: { value: new THREE.Vector2(1, 1) }, radius: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: `
          uniform sampler2D map; uniform vec2 size; uniform float radius; varying vec2 vUv;
          void main() {
            gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            vec2 q = abs((vUv - 0.5) * size) - (size * 0.5 - radius);
            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
            gl_FragColor.rgb = mix(vec3(1.0), gl_FragColor.rgb, clamp(0.5 - d, 0.0, 1.0));
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    quad.frustumCulled = false;
    const blit = new THREE.Scene();
    blit.add(quad);
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return { camera, key, rim, target, backdrop, backdropScene, quad, blit, flat };
  }, []);

  useEffect(() => {
    scene.add(parts.key, parts.key.target, parts.rim, parts.rim.target);
    return () => {
      scene.remove(parts.key, parts.key.target, parts.rim, parts.rim.target);
      parts.target.dispose();
      parts.backdrop.geometry.dispose();
      (parts.backdrop.material as THREE.Material).dispose();
      parts.quad.geometry.dispose();
      (parts.quad.material as THREE.Material).dispose();
    };
  }, [scene, parts]);

  const tmp = useMemo(() => ({ head: new THREE.Vector3(), size: new THREE.Vector2(), frame: 0 }), []);

  useFrame(() => drawPortrait(gl, scene, parts, slot.current, head.current, tmp), PORTRAIT_PRIORITY);
  return null;
}

type Parts = {
  camera: THREE.PerspectiveCamera;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  target: THREE.WebGLRenderTarget;
  backdropScene: THREE.Scene;
  blit: THREE.Scene;
  quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  flat: THREE.OrthographicCamera;
};

function drawPortrait(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  parts: Parts,
  el: HTMLElement | null,
  pose: PortraitPose | null,
  tmp: { head: THREE.Vector3; size: THREE.Vector2; frame: number },
) {
  if (!el || !pose) {
    tmp.frame = 0;
    return;
  }
  const canvas = gl.domElement.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4 || r.bottom < canvas.top || r.top > canvas.bottom) {
    tmp.frame = 0;
    return;
  }
  const { target } = parts;
  const dpr = gl.getPixelRatio();
  // Supersampled a little for crisp fur.
  const w = Math.round(r.width * dpr * 1.5);
  const hh = Math.round(r.height * dpr * 1.5);
  const resized = target.width !== w || target.height !== hh;
  if (resized) target.setSize(w, hh);
  const autoClear = gl.autoClear;
  const shadows = gl.shadowMap.autoUpdate;
  gl.autoClear = false;
  gl.shadowMap.autoUpdate = false;
  // Every other frame; a slot that just appeared (or changed size) at once, so it's never empty.
  tmp.frame += 1;
  if (resized || tmp.frame % 2 === 1) renderFace(gl, scene, parts, pose, r, tmp.head);

  // Into the slot (WebGL's y runs up from the bottom).
  gl.setRenderTarget(null);
  gl.getSize(tmp.size);
  const x = r.left - canvas.left;
  const y = canvas.bottom - r.bottom;
  const u = parts.quad.material.uniforms;
  (u.size.value as THREE.Vector2).set(r.width * dpr, r.height * dpr);
  u.radius.value = parseFloat(getComputedStyle(el).borderTopLeftRadius) * dpr || 0;
  gl.setScissorTest(true);
  gl.setScissor(x, y, r.width, r.height);
  gl.setViewport(x, y, r.width, r.height);
  gl.render(parts.blit, parts.flat);
  gl.setScissorTest(false);
  gl.setViewport(0, 0, tmp.size.x, tmp.size.y);
  gl.autoClear = autoClear;
  gl.shadowMap.autoUpdate = shadows;
}

/** Draws Salty's face, from in front of it, into the portrait's target. */
function renderFace(gl: THREE.WebGLRenderer, scene: THREE.Scene, parts: Parts, pose: PortraitPose, r: DOMRect, at: THREE.Vector3) {
  const { camera, key, rim, target } = parts;
  // In front of his face, square to his body.
  pose.head.getWorldPosition(at);
  // Far enough back for his whole head, ears to collar, with a little room round it.
  const { x, z, turn } = pose.stand;
  camera.position.set(0.03, 0, 1.3).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
  camera.position.set(x + camera.position.x, at.y + 0.015, z + camera.position.z);
  camera.lookAt(at.x, at.y - 0.03, at.z);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
  key.position.set(0.5, 0.6, 0.9).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn).add(at);
  key.target.position.copy(at);
  rim.position.set(-0.6, 0.3, -0.7).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn).add(at);
  rim.target.position.copy(at);

  gl.setRenderTarget(target);
  gl.clear(true, true, true);
  gl.render(parts.backdropScene, parts.flat);
  gl.clearDepth();
  const background = scene.background;
  scene.background = null;
  pose.face();
  gl.render(scene, camera);
  pose.restore();
  scene.background = background;
}

/**
 * Draws the lab when there's no effect composer (low quality, and the
 * hologram table): once any frame callback has a priority, the canvas stops
 * rendering by itself.
 */
export function MainRender() {
  useFrame(({ gl, scene, camera }) => {
    gl.render(scene, camera);
  }, 1);
  return null;
}
