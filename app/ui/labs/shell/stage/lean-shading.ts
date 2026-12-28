import * as THREE from "three";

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
