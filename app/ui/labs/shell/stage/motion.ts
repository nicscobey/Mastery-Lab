import * as THREE from "three";

// Where the things that move by themselves (Salty, the hands and what they
// carry) were on the screen a frame ago, dot by dot. With it, the picture
// built up over the last frames follows them (fewer-dots.ts). Everything
// else only moves with the view, which can be worked out from its depth.
// Glass and what's printed on it leave no depth, so they're in here too,
// moving or not: a burette's scale has to stay put on its burette.

/** A camera layer of its own for the moment they're drawn; the shell's others are in layers.ts. */
const MOVING_LAYER = 9;

const vertexShader = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform mat4 view;
uniform mat4 viewWas;
uniform mat4 modelWas;
out vec4 now;
out vec4 was;
#ifdef USE_SKINNING
  uniform highp sampler2D bonesWas;
  uniform mat4 bindInverseWas;
  mat4 boneWas(const in float i) {
    int size = textureSize(bonesWas, 0).x;
    int j = int(i) * 4;
    int x = j % size;
    int y = j / size;
    return mat4(texelFetch(bonesWas, ivec2(x, y), 0), texelFetch(bonesWas, ivec2(x + 1, y), 0), texelFetch(bonesWas, ivec2(x + 2, y), 0), texelFetch(bonesWas, ivec2(x + 3, y), 0));
  }
#endif
void main() {
  #include <morphinstance_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  vec3 before = transformed;
  #include <skinbase_vertex>
  #include <skinning_vertex>
  #ifdef USE_SKINNING
    vec4 at = bindMatrix * vec4(before, 1.0);
    before = (bindInverseWas * (boneWas(skinIndex.x) * at * skinWeight.x + boneWas(skinIndex.y) * at * skinWeight.y + boneWas(skinIndex.z) * at * skinWeight.z + boneWas(skinIndex.w) * at * skinWeight.w)).xyz;
  #endif
  now = view * modelMatrix * vec4(transformed, 1.0);
  was = viewWas * modelWas * vec4(before, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}`;
const fragmentShader = `
in vec4 now;
in vec4 was;
void main() {
  // How far to go back for it, how far off it is, and how far off it was (0: nothing here).
  gl_FragColor = vec4((was.xy / was.w - now.xy / now.w) * 0.5, now.w, max(was.w, 0.0));
}`;

type Skinned = THREE.Mesh & { isSkinnedMesh?: boolean; skeleton: THREE.Skeleton; bindMatrixInverse: THREE.Matrix4 };
type Last = { model: THREE.Matrix4; bindInverse: THREE.Matrix4; frame: number };
type Bones = { was: Float32Array; texture: THREE.DataTexture; frame: number; moved: boolean };

/** Moved by less than this (meters, or a turn's share of one) since the last frame counts as still. */
const STILL = 1e-5;
const differ = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  for (let i = 0; i < a.length; i += 1) if (Math.abs(a[i] - b[i]) > STILL) return true;
  return false;
};

/** What kind of thing it is: solid, glass (or printed on glass), or neither (liquids, light, shadows: they go with what's behind them). */
export function kind(o: THREE.Object3D): "solid" | "glass" | null {
  const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean };
  if (!mesh.isMesh || mesh.isInstancedMesh) return null;
  const all = [mesh.material].flat() as THREE.MeshPhysicalMaterial[];
  if (all.length === 0 || !all.every((m) => m.visible)) return null;
  if (all.some((m) => m.transmission > 0 || (m.transparent && m.map))) return "glass";
  return all.every((m) => m.depthWrite && !m.transparent) ? "solid" : null;
}

export class Motion {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  private readonly material: THREE.ShaderMaterial;
  private readonly last = new WeakMap<THREE.Object3D, Last>();
  private readonly bones = new Map<THREE.Skeleton, Bones>();
  private frame = 0;
  private empty = false;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      blending: THREE.NoBlending,
      side: THREE.DoubleSide,
      uniforms: { view: { value: new THREE.Matrix4() }, viewWas: { value: new THREE.Matrix4() }, modelWas: { value: new THREE.Matrix4() }, bindInverseWas: { value: new THREE.Matrix4() }, bonesWas: { value: null } },
    });
    material.onBeforeRender = (...[, , , , object]: Parameters<THREE.Material["onBeforeRender"]>) => {
      const o = object as unknown as Skinned;
      const was = this.last.get(o)!;
      material.uniforms.modelWas.value.copy(was.model);
      if (o.isSkinnedMesh) {
        material.uniforms.bindInverseWas.value.copy(was.bindInverse);
        material.uniforms.bonesWas.value = this.bones.get(o.skeleton)!.texture;
      }
      material.uniformsNeedUpdate = true;
    };
    this.material = material;
  }

  /** What to draw: what moved since the last frame, and all the glass. Call it once a frame, with everything where it's drawn. */
  find(scene: THREE.Object3D, camera: THREE.Camera): THREE.Mesh[] {
    this.frame += 1;
    for (const [skeleton, b] of this.bones) {
      if (b.frame >= this.frame - 2) continue;
      b.texture.dispose();
      this.bones.delete(skeleton);
    }
    const moved: THREE.Mesh[] = [];
    scene.traverseVisible((o) => {
      const what = kind(o);
      if (!what || !o.layers.test(camera.layers)) return;
      const was = this.last.get(o);
      // Not there a frame ago: there's nowhere to go back to.
      if (was?.frame !== this.frame - 1) return;
      const skin = o as Skinned;
      if (what === "glass" || differ(o.matrixWorld.elements, was.model.elements) || (skin.isSkinnedMesh && this.bend(skin.skeleton)?.moved)) moved.push(skin);
    });
    return moved;
  }

  private bend(skeleton: THREE.Skeleton) {
    const b = this.bones.get(skeleton);
    if (!b || !skeleton.boneMatrices || b.was.length !== skeleton.boneMatrices.length) return null;
    if (b.frame !== this.frame) Object.assign(b, { frame: this.frame, moved: differ(b.was, skeleton.boneMatrices) });
    return b;
  }

  /** Draws where they were. The camera is the one the lab was just drawn with; `view` and `viewWas` are without the small shift. */
  draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, view: THREE.Matrix4, viewWas: THREE.Matrix4) {
    const moved = this.find(scene, camera).filter((o) => !(o as Skinned).isSkinnedMesh || this.bones.has((o as Skinned).skeleton));
    if (moved.length > 0 || !this.empty) {
      const { background, overrideMaterial, matrixWorldAutoUpdate } = scene;
      const { autoClear } = gl;
      const mask = camera.layers.mask;
      const color = gl.getClearColor(new THREE.Color());
      const alpha = gl.getClearAlpha();
      try {
        gl.setRenderTarget(this.target);
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, false);
        if (moved.length > 0) {
          this.material.uniforms.view.value.copy(view);
          this.material.uniforms.viewWas.value.copy(viewWas);
          scene.background = null;
          scene.overrideMaterial = this.material;
          scene.matrixWorldAutoUpdate = false;
          gl.autoClear = false;
          camera.layers.set(MOVING_LAYER);
          for (const o of moved) o.layers.enable(MOVING_LAYER);
          gl.render(scene, camera);
        }
      } finally {
        for (const o of moved) o.layers.disable(MOVING_LAYER);
        camera.layers.mask = mask;
        scene.background = background;
        scene.overrideMaterial = overrideMaterial;
        scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
        gl.autoClear = autoClear;
        gl.setClearColor(color, alpha);
      }
      this.empty = moved.length === 0;
    }
    this.remember(scene, camera);
  }

  /** Keeps where everything is, for the next frame. */
  remember(scene: THREE.Object3D, camera: THREE.Camera) {
    scene.traverseVisible((o) => {
      if (!kind(o) || !o.layers.test(camera.layers)) return;
      let was = this.last.get(o);
      if (!was) this.last.set(o, (was = { model: new THREE.Matrix4(), bindInverse: new THREE.Matrix4(), frame: 0 }));
      was.model.copy(o.matrixWorld);
      was.frame = this.frame;
      const skin = o as Skinned;
      if (!skin.isSkinnedMesh) return;
      was.bindInverse.copy(skin.bindMatrixInverse);
      this.keepBones(skin.skeleton);
    });
  }

  private keepBones(skeleton: THREE.Skeleton) {
    const { boneMatrices } = skeleton;
    if (!boneMatrices) return;
    let b = this.bones.get(skeleton);
    if (b && b.was.length !== boneMatrices.length) {
      b.texture.dispose();
      b = undefined;
    }
    if (!b) {
      // Laid out as three.js lays out the bones: four dots for each.
      const size = Math.sqrt(boneMatrices.length / 4);
      const was = new Float32Array(boneMatrices.length);
      b = { was, texture: new THREE.DataTexture(was, size, size, THREE.RGBAFormat, THREE.FloatType), frame: this.frame, moved: false };
      this.bones.set(skeleton, b);
    }
    b.frame = this.frame;
    if (!differ(b.was, boneMatrices as Float32Array)) return;
    b.was.set(boneMatrices as Float32Array);
    b.texture.needsUpdate = true;
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    for (const b of this.bones.values()) b.texture.dispose();
    this.bones.clear();
  }
}
