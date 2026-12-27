import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { drawOnce } from "@/app/ui/labs/shell/stage/draw-once";
import { leanShading, type Shading } from "@/app/ui/labs/shell/stage/lean-shading";
import { tooSlowForMedium } from "@/app/ui/labs/shell/stage/speed-check";

// The lab's solid things are drawn once a frame, not twice, when there's
// glass (app/ui/labs/shell/stage/draw-once.ts). The renderer here is a
// stand-in that goes through its list in three.js's order: what's behind the
// glass (solid things only), then solid, glass and see-through things.

type Item = { object: { name: string; onAfterRender?: () => void } };
const item = (name: string): Item => ({ object: { name } });

function lab(things: { opaque: string[]; transmissive: string[]; transparent: string[] }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("white");
  const camera = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4) });
  const drawn: string[] = [];
  const sort = () => undefined;
  const list = { opaque: [] as Item[], transmissive: [] as Item[], transparent: [] as Item[], sort: sort as (...a: unknown[]) => void };
  const draw = (where: string, items: Item[]) => {
    for (const i of [...items]) {
      drawn.push(`${where}:${i.object.name || "copy"}`);
      i.object.onAfterRender?.();
    }
  };
  let into: THREE.WebGLRenderTarget | null = target;
  const gl = {
    sortObjects: true,
    autoClear: true,
    renderLists: { get: () => list },
    getRenderTarget: () => into,
    render(what: THREE.Scene) {
      list.opaque = Object.assign(list.opaque, { length: 0 });
      list.opaque.push(...things.opaque.map(item));
      list.transmissive.splice(0, Infinity, ...things.transmissive.map(item));
      list.transparent.splice(0, Infinity, ...things.transparent.map(item));
      list.sort();
      if (list.transmissive.length > 0) draw("behind", list.opaque);
      if (what.background) drawn.push("clear");
      draw("lab", list.opaque);
      draw("lab", list.transmissive);
      draw("lab", list.transparent);
    },
  };
  const original = gl.render;
  const undo = drawOnce(gl as unknown as THREE.WebGLRenderer, scene, () => camera, () => target);
  const render = (cam: THREE.Camera = camera) => {
    drawn.length = 0;
    (gl.render as (s: THREE.Scene, c: THREE.Camera) => void)(scene, cam);
    return [...drawn];
  };
  return { gl, scene, camera, list, sort, original, undo, render, aim: (t: THREE.WebGLRenderTarget | null) => void (into = t) };
}

const ROOM = { opaque: ["bench", "wall"], transmissive: ["burette"], transparent: ["water"] };

test("solid things are drawn once; the glass sees a copy of them, and they're never drawn over", () => {
  const { render, scene, gl } = lab(ROOM);
  assert.deepEqual(render(), ["clear", "lab:bench", "lab:wall", "behind:copy", "lab:burette", "lab:water"]);
  // The scene and renderer are as they were, for whatever is drawn next.
  assert.ok(scene.background);
  assert.equal(scene.matrixWorldAutoUpdate, true);
  assert.equal(gl.autoClear, true);
});

test("nothing is left out when there's no glass, or for any other drawing of the scene", () => {
  const plain = lab({ ...ROOM, transmissive: [] });
  assert.deepEqual(plain.render(), ["clear", "lab:bench", "lab:wall", "lab:water"]);
  const asBefore = ["behind:bench", "behind:wall", "clear", "lab:bench", "lab:wall", "lab:burette", "lab:water"];
  const l = lab(ROOM);
  assert.deepEqual(l.render(new THREE.PerspectiveCamera()), asBefore, "another camera");
  l.aim(null);
  assert.deepEqual(l.render(), asBefore, "straight to the screen");
});

test("the scene is put back as it was if a drawing fails, and undoing it leaves no trace", () => {
  const l = lab(ROOM);
  const broken = l.list.sort;
  l.render();
  assert.notEqual(l.list.sort, broken);
  const bg = l.scene.background;
  Object.defineProperty(l.list, "transparent", { get: () => { throw new Error("lost"); }, configurable: true });
  assert.throws(() => l.render(), /lost/);
  assert.equal(l.scene.background, bg);
  l.undo();
  assert.equal(l.gl.render, l.original);
  assert.equal(l.list.sort, l.sort);
});

test("the corner shading draws straight into the next picture, and as it was made when it can't", () => {
  const target = (type: THREE.TextureDataType = THREE.HalfFloatType, samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type, samples });
  const own = target();
  const log: string[] = [];
  const pass: Shading = {
    renderToScreen: false,
    outputTargetInternal: own,
    transparencyRenderTargetDWFalse: target(),
    transparencyRenderTargetDWTrue: null,
    copyQuad: { material: { uniforms: { tDiffuse: { value: null } } }, render: () => void log.push("copied") },
    render(gl, input, output) {
      log.push(this.outputTargetInternal === output ? "straight" : "own");
      this.copyQuad.material.uniforms.tDiffuse.value = this.outputTargetInternal.texture;
      this.copyQuad.render(gl);
    },
  };
  leanShading(pass);
  leanShading(pass); // before every frame
  assert.equal(pass.transparencyRenderTargetDWFalse!.texture.type, THREE.UnsignedByteType);
  const run = (output: THREE.WebGLRenderTarget | null, screen = false) => {
    log.length = 0;
    pass.renderToScreen = screen;
    pass.render(null as unknown as THREE.WebGLRenderer, target(), output);
    assert.equal(pass.outputTargetInternal, own);
    return log.join(" ");
  };
  assert.equal(run(target()), "straight");
  assert.equal(run(target(THREE.UnsignedByteType)), "own copied");
  assert.equal(run(target(THREE.HalfFloatType, 4)), "own copied");
  assert.equal(run(null, true), "own copied");
});

test("only graphics that are clearly too slow rule out Medium; not knowing doesn't", () => {
  assert.equal(tooSlowForMedium(16), true); // the quickest seen on an Intel Iris Plus
  assert.equal(tooSlowForMedium(10), false);
  assert.equal(tooSlowForMedium(null), false);
});
