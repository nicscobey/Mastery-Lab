import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error -- it comes without types
import { N8AOPostPass } from "n8ao";
import * as THREE from "three";
import { leanSeeThrough, type SeeThrough } from "@/app/ui/labs/shell/stage/lean-shading";

// The corner shading leaves see-through things unshaded. The leaner way of
// finding them (app/ui/labs/shell/stage/lean-shading.ts) must draw the same
// things, into the same two pictures, against the same depth, as n8ao's own.

const thing = (name: string, material: THREE.MeshBasicMaterialParameters) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(material));
  m.name = name;
  return m;
};

function lab() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#dfe4ea");
  const hidden = thing("hidden", { transparent: true });
  hidden.visible = false;
  const solid = thing("treated as solid", { transparent: true });
  solid.userData.treatAsOpaque = true;
  scene.add(thing("wall", {}), thing("water", { transparent: true, depthWrite: false }), thing("jersey", { transparent: true }), hidden, solid);
  const light = new THREE.WebGLRenderTarget(8, 8);
  const deep = new THREE.WebGLRenderTarget(8, 8, { depthTexture: new THREE.DepthTexture(8, 8) });
  // What each picture holds, as the graphics card would leave it.
  const color = new Map<unknown, string[]>();
  const depth = new Map<unknown, string[]>();
  let into: THREE.WebGLRenderTarget | null = null;
  let copies = 0;
  const depthOf = () => into!.depthTexture ?? into!;
  const clearColor = new THREE.Color("#123456");
  let clearAlpha = 0.5;
  const gl = {
    autoClear: true,
    autoClearDepth: true,
    getClearColor: (c: THREE.Color) => c.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setClearColor: (c: THREE.Color, a: number) => {
      clearColor.copy(c);
      clearAlpha = a;
    },
    setRenderTarget: (t: THREE.WebGLRenderTarget) => void (into = t),
    clear: (c: boolean, d: boolean) => {
      if (c) color.set(into, []);
      if (d) depth.set(depthOf(), []);
    },
    render(what: THREE.Object3D) {
      if (gl.autoClear) {
        color.set(into, []);
        if (gl.autoClearDepth) depth.set(depthOf(), []);
      }
      assert.ok(what !== scene || scene.background === null, "nothing behind them");
      what.traverseVisible((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!m) return;
        color.get(into)!.push(`${o.name} over ${depth.get(depthOf())!.join("+")}`);
        if (m.depthWrite) depth.get(depthOf())!.push(o.name);
      });
    },
  };
  const pass = {
    scene,
    camera: new THREE.PerspectiveCamera(),
    depthTexture: new THREE.Texture(),
    configuration: { depthBufferType: 1 },
    depthCopyPass: {
      material: { uniforms: { depthTexture: { value: null }, reverseDepthBuffer: { value: false } } },
      render: () => {
        copies += 1;
        depth.get(depthOf())!.push("the lab's depth");
      },
    },
    transparencyRenderTargetDWFalse: light,
    transparencyRenderTargetDWTrue: deep,
    renderTransparency: N8AOPostPass.prototype.renderTransparency,
  } as unknown as SeeThrough;
  const draw = () => {
    copies = 0;
    pass.renderTransparency(gl as unknown as THREE.WebGLRenderer);
    return { light: color.get(light), solid: color.get(deep), depth: depth.get(deep.depthTexture), copies };
  };
  const state = () => ({ visible: scene.children.map((o) => o.visible), background: scene.background, auto: scene.matrixWorldAutoUpdate, clear: [clearColor.getHex(), clearAlpha, gl.autoClear, gl.autoClearDepth] });
  return { scene, pass, draw, state };
}

test("the same two pictures and depth as the corner shading's own way, with one copy of the depth fewer", () => {
  const { pass, draw, state } = lab();
  const before = state();
  const own = draw();
  assert.deepEqual(own.light, ["water over the lab's depth"]);
  assert.deepEqual(own.solid, ["jersey over the lab's depth"]);
  leanSeeThrough(pass);
  assert.deepEqual(draw(), { ...own, copies: own.copies - 1 });
  assert.deepEqual(draw(), { ...own, copies: own.copies - 1 }, "and again on the next frame");
  assert.deepEqual(state(), before, "everything is put back");
});

test("with nothing see-through in view, both pictures are empty", () => {
  const { scene, pass, draw } = lab();
  leanSeeThrough(pass);
  draw();
  for (const o of scene.children) if (o.name !== "wall") o.visible = false;
  const { light, solid } = draw();
  assert.deepEqual([light, solid], [[], []]);
});

test("something that never takes corner shading is drawn the way it was made", () => {
  const { scene, pass, draw } = lab();
  const marked = thing("marked", {});
  marked.userData.cannotReceiveAO = true;
  scene.add(marked);
  const own = draw();
  leanSeeThrough(pass);
  assert.deepEqual(draw(), own);
});
