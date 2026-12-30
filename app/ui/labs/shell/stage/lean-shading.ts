import * as THREE from "three";

/** What the corner shading draws see-through things with, to leave them unshaded. */
export type SeeThrough = {
  scene: THREE.Scene;
  camera: THREE.Camera;
  depthTexture: THREE.Texture | null;
  depthCopyPass: { material: { uniforms: Record<string, { value: unknown }> }; render: (gl: THREE.WebGLRenderer) => void };
  transparencyRenderTargetDWFalse?: THREE.WebGLRenderTarget | null;
  transparencyRenderTargetDWTrue?: THREE.WebGLRenderTarget | null;
  renderTransparency: (gl: THREE.WebGLRenderer) => void;
};

/** The parts of the corner shading's step used here. */
export type Shading = {
  render: (gl: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget | null, ...rest: unknown[]) => void;
  renderToScreen: boolean;
  outputTargetInternal: THREE.WebGLRenderTarget;
  copyQuad: { material: { uniforms: Record<string, { value: unknown }> }; render: (gl: THREE.WebGLRenderer) => void };
  transparencyRenderTargetDWFalse?: THREE.WebGLRenderTarget | null;
  transparencyRenderTargetDWTrue?: THREE.WebGLRenderTarget | null;
};
export const isShading = (pass: object): pass is Shading => "outputTargetInternal" in pass && "copyQuad" in pass;
const lean = new WeakSet<Shading>();
/** Stands in for the copying step: it's told what to copy, and doesn't. */
const noCopy: Shading["copyQuad"] = { material: { uniforms: { tDiffuse: { value: null } } }, render: () => undefined };

/** Leaves out the corner shading's last copy, and keeps its two pictures of see-through things small (lean-effects.tsx). */
export function leanShading(pass: Shading) {
  for (const t of [pass.transparencyRenderTargetDWFalse, pass.transparencyRenderTargetDWTrue]) {
    if (!t || t.texture.type === THREE.UnsignedByteType) continue;
    t.texture.type = THREE.UnsignedByteType;
    t.dispose(); // made again, smaller, when it's next drawn into
  }
  if (lean.has(pass)) return;
  lean.add(pass);
  if ("renderTransparency" in pass) leanSeeThrough(pass as unknown as SeeThrough);
  const render = pass.render;
  pass.render = function (gl, input, output, ...rest) {
    // Only when the two pictures hold the same kind of colors: otherwise as it was made.
    if (this.renderToScreen || !output || output.samples > 0 || output.texture.type !== input.texture.type) return render.call(this, gl, input, output, ...rest);
    const { outputTargetInternal, copyQuad } = this;
    this.outputTargetInternal = output;
    this.copyQuad = noCopy;
    try {
      render.call(this, gl, input, output, ...rest);
    } finally {
      this.outputTargetInternal = outputTargetInternal;
      this.copyQuad = copyQuad;
    }
  };
}

const black = new THREE.Color(0, 0, 0);
type Drawn = THREE.Object3D & { material?: THREE.Material };

/**
 * The corner shading draws the lab's see-through things twice, into pictures
 * of their own: those that leave the depth alone, then those that change it.
 * Each time it first copies the whole lab's depth. The first kind doesn't
 * change that copy, so here both use one, and everything stays where it was a
 * moment ago instead of being worked out again. The two pictures are the same.
 */
export function leanSeeThrough(pass: SeeThrough) {
  const asMade = pass.renderTransparency;
  pass.renderTransparency = function (gl) {
    const { scene, camera, depthCopyPass, transparencyRenderTargetDWFalse: light, transparencyRenderTargetDWTrue: solid } = this;
    const all: { o: Drawn; visible: boolean; kind: "light" | "solid" | null }[] = [];
    let special = !light || !solid?.depthTexture || !depthCopyPass;
    scene.traverse((o: Drawn) => {
      const m = o.material;
      if (!m) return;
      if (o.userData.cannotReceiveAO) special = true;
      all.push({ o, visible: o.visible, kind: !m.transparent || o.userData.treatAsOpaque ? null : m.depthWrite ? "solid" : "light" });
    });
    // Something it treats in its own way: as it was made.
    if (special) return asMade.call(this, gl);
    if (light!.depthTexture !== solid!.depthTexture) {
      light!.depthTexture = solid!.depthTexture;
      light!.dispose(); // made again, with the depth they share
    }
    const { background, matrixWorldAutoUpdate } = scene;
    const { autoClear } = gl;
    const color = gl.getClearColor(new THREE.Color());
    const alpha = gl.getClearAlpha();
    const show = (kind: "light" | "solid") => {
      let any = false;
      for (const x of all) {
        x.o.visible = x.visible && x.kind === kind;
        any ||= x.o.visible;
      }
      return any;
    };
    try {
      scene.background = null;
      scene.matrixWorldAutoUpdate = false;
      gl.autoClear = false;
      gl.setClearColor(black, 0);
      gl.setRenderTarget(light!);
      gl.clear(true, true, true);
      depthCopyPass.material.uniforms.depthTexture.value = this.depthTexture;
      depthCopyPass.render(gl);
      if (show("light")) gl.render(scene, camera);
      gl.setRenderTarget(solid!);
      gl.clear(true, false, false);
      if (show("solid")) gl.render(scene, camera);
    } finally {
      for (const x of all) x.o.visible = x.visible;
      scene.background = background;
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      gl.autoClear = autoClear;
      gl.setClearColor(color, alpha);
    }
  };
}
