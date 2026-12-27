import * as THREE from "three";

// Real glass shows what's behind it, bent. For that, three.js draws every
// solid thing in the lab into a picture of its own, and then draws them all
// again for the lab itself. Here they're drawn once: first the solid things,
// into the lab's picture; then that picture, with its depth, is copied to
// where the glass looks; then the glass and the see-through things.

/** three.js's list of what a drawing of the scene shows, in the order it's drawn. */
type DrawList = {
  opaque: unknown[];
  transmissive: unknown[];
  transparent: unknown[];
  sort: (opaque: unknown, transparent: unknown) => void;
};

/** Covers the screen with a picture and its depth. */
function copier() {
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { picture: { value: null }, depth: { value: null } },
    vertexShader: `void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`,
    fragmentShader: `
      precision highp float;
      uniform highp sampler2D picture;
      uniform highp sampler2D depth;
      out highp vec4 color;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy);
        color = texelFetch(picture, at, 0);
        gl_FragDepth = texelFetch(depth, at, 0).r;
      }`,
    depthFunc: THREE.AlwaysDepth,
    blending: THREE.NoBlending,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setDrawRange(0, 3);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.layers.enableAll();
  return { mesh, material, geometry };
}

/**
 * Draws the lab's solid things once a frame instead of twice, when there's
 * glass in view. `target` is the finishing effects' picture, which the lab is
 * drawn into; other drawings of the scene are left alone. Returns what undoes it.
 */
export function drawOnce(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: () => THREE.Camera, target: () => THREE.WebGLRenderTarget | null) {
  // A headset's browser throws the smoothed picture away once it's been copied out, so nothing can be added to it.
  if (typeof navigator !== "undefined" && /OculusBrowser/.test(navigator.userAgent)) return () => undefined;
  const render = gl.render;
  const { mesh, material, geometry } = copier();
  let step: "solid" | "rest" | null = null;
  let glass = false;
  let patched: { list: DrawList; sort: DrawList["sort"] } | null = null;

  const patch = () => {
    const list = gl.renderLists.get(scene, 0) as unknown as DrawList;
    if (patched?.list === list) return;
    if (patched) patched.list.sort = patched.sort;
    const sort = list.sort;
    patched = { list, sort };
    // three.js sorts its list when it's complete, before it draws anything from it.
    list.sort = (...by) => {
      sort(...by);
      if (step === "solid") {
        glass = list.transmissive.length > 0;
        if (!glass) return;
        list.transmissive.length = 0;
        list.transparent.length = 0;
      } else if (step === "rest") {
        list.opaque.length = 0;
        list.opaque.push({ id: mesh.id, object: mesh, geometry, material, group: null });
        // It's only for what the glass sees: gone again before the lab's own picture is drawn on.
        mesh.onAfterRender = () => void (list.opaque.length = 0);
      }
    };
  };

  gl.render = function (what, cam) {
    const into = gl.getRenderTarget();
    const lab = target();
    if (what !== scene || cam !== camera() || !into || into !== lab || !lab.depthTexture || !gl.sortObjects || step !== null) return render.call(this, what, cam);
    patch();
    const { background, matrixWorldAutoUpdate } = scene;
    const { autoClear } = gl;
    try {
      step = "solid";
      render.call(this, scene, cam);
      if (!glass) return;
      step = "rest";
      material.uniforms.picture.value = lab.texture;
      material.uniforms.depth.value = lab.depthTexture;
      // On top of what's there, with everything where it was a moment ago.
      scene.background = null;
      scene.matrixWorldAutoUpdate = false;
      gl.autoClear = false;
      render.call(this, scene, cam);
    } finally {
      step = null;
      scene.background = background;
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      gl.autoClear = autoClear;
    }
  };
  return () => {
    gl.render = render;
    if (patched) patched.list.sort = patched.sort;
    geometry.dispose();
    material.dispose();
  };
}
