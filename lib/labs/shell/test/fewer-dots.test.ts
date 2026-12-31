import assert from "node:assert/strict";
import { test } from "node:test";
import type { EffectComposer } from "postprocessing";
import * as THREE from "three";
import { canBuild, fewerDots, readFiner, SHARE, shift, STEPS } from "@/app/ui/labs/shell/stage/fewer-dots";
import { kind, Motion } from "@/app/ui/labs/shell/stage/motion";

// Drawing fewer dots and building the full picture from the last frames
// (app/ui/labs/shell/stage/fewer-dots.ts), and following what moves
// (motion.ts). How it looks is checked in a real browser: e2e/41-lab-speed.

test("each frame's shift stays within a dot, and together they cover it evenly", () => {
  const all = Array.from({ length: STEPS }, (_, i) => shift(i));
  for (const [x, y] of all) assert.ok(Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5);
  assert.equal(new Set(all.map(String)).size, STEPS);
  for (const axis of [0, 1]) {
    assert.ok(Math.abs(all.reduce((sum, s) => sum + s[axis], 0) / STEPS) < 0.06);
    // Every quarter of the dot gets its share.
    for (let q = 0; q < 4; q += 1) assert.ok(all.filter((s) => Math.floor((s[axis] + 0.5) * 4) === q).length >= STEPS / 4 - 2);
  }
  assert.deepEqual(shift(STEPS), shift(0));
});

test("only a browser that can keep fine pictures builds them", () => {
  const having = (...names: string[]) => ({ extensions: { has: (n: string) => names.includes(n) } }) as unknown as THREE.WebGLRenderer;
  assert.equal(canBuild(having()), false);
  assert.equal(canBuild(having("EXT_color_buffer_float")), true);
  assert.equal(canBuild(having("EXT_color_buffer_half_float")), true);
});

const mesh = (material: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(), material);
const solid = () => mesh(new THREE.MeshStandardMaterial());
const glass = () => mesh(new THREE.MeshPhysicalMaterial({ transmission: 1 }));

test("what's solid, what's glass, and what's neither", () => {
  assert.equal(kind(solid()), "solid");
  assert.equal(kind(glass()), "glass");
  assert.equal(kind(mesh(new THREE.MeshBasicMaterial({ transparent: true, map: new THREE.Texture() }))), "glass"); // a printed scale
  assert.equal(kind(mesh(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false }))), null); // a liquid
  assert.equal(kind(mesh(new THREE.MeshStandardMaterial({ visible: false }))), null);
  assert.equal(kind(new THREE.Group()), null);
});

test("it follows what moves, all the glass, and nothing that wasn't there a frame ago", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const [still, hand, burette, late] = [solid(), solid(), glass(), solid()];
  scene.add(still, hand, burette);
  const motion = new Motion();
  const frame = () => {
    scene.updateMatrixWorld();
    const found = motion.find(scene, camera);
    motion.remember(scene, camera);
    return found;
  };
  assert.deepEqual(frame(), []);
  assert.deepEqual(frame(), [burette]);
  hand.position.x = 0.01;
  scene.add(late);
  assert.deepEqual(frame(), [hand, burette]);
  late.position.x = 1;
  assert.deepEqual(frame(), [burette, late]);
  // Hidden for a frame: there's nowhere to go back to when it returns.
  hand.visible = false;
  frame();
  hand.visible = true;
  hand.position.x = 2;
  assert.deepEqual(frame(), [burette]);
  motion.dispose();
});

test("a hand that only bends its fingers moves too", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry();
  const count = geometry.getAttribute("position").count;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(0.25), 4));
  const hand = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  const finger = new THREE.Bone();
  hand.add(finger);
  scene.add(hand);
  scene.updateMatrixWorld();
  hand.bind(new THREE.Skeleton([finger]));
  hand.skeleton.computeBoneTexture();
  const motion = new Motion();
  const frame = () => {
    scene.updateMatrixWorld();
    hand.skeleton.update();
    const found = motion.find(scene, camera);
    motion.remember(scene, camera);
    return found;
  };
  frame();
  assert.deepEqual(frame(), []);
  finger.rotation.x = 0.1;
  assert.deepEqual(frame(), [hand]);
  assert.deepEqual(frame(), []);
  motion.dispose();
});

test("labels are read finer while it's on, and as before when it's off", () => {
  const scene = new THREE.Scene();
  const label = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const plain = new THREE.MeshStandardMaterial();
  scene.add(mesh(label), mesh(plain));
  const before = JSON.stringify(label.defines);
  readFiner(scene, true);
  assert.ok("FEWER_DOTS" in label.defines!);
  assert.ok(!("FEWER_DOTS" in (plain.defines ?? {})));
  const { version } = label;
  readFiner(scene, true);
  assert.equal(label.version, version, "asked for once, not every frame");
  readFiner(scene, false);
  assert.equal(JSON.stringify(label.defines), before);
  // The line it changes is still there in this version of three.js.
  assert.match(THREE.ShaderChunk.map_fragment, /FEWER_DOTS[\s\S]*vMapUv, -1\.0/);
});

test("the lab is drawn at a share of the size, the camera is left as it was, and turning it off undoes it all", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.05, 30);
  scene.add(camera, solid());
  const into: (THREE.WebGLRenderTarget | null)[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const gl = {
    autoClear: true,
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(1600, 1000),
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 1,
    setClearColor: () => {},
    clear: () => {},
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => (target = t),
    render: () => into.push(target),
  } as unknown as THREE.WebGLRenderer;
  const sizes: number[][] = [];
  const blur = { effects: [{ bokehScale: 2 }], setSize: (w: number, h: number) => sizes.push([w, h]) };
  const views: (typeof camera.view)[] = [];
  let screen: THREE.WebGLRenderTarget | null = null;
  const composer = {
    inputBuffer: new THREE.WebGLRenderTarget(1600, 1000, { depthTexture: new THREE.DepthTexture(1600, 1000) }),
    outputBuffer: new THREE.WebGLRenderTarget(1600, 1000),
    passes: [blur],
    render() {
      views.push(camera.view && { ...camera.view });
      gl.setRenderTarget(null);
      screen = target;
    },
  } as unknown as EffectComposer;
  const own = composer.render;
  const undo = fewerDots(gl, scene, () => camera, composer);
  composer.render(0.016);
  composer.render(0.016);
  assert.deepEqual([composer.inputBuffer.width, composer.inputBuffer.height], [1600 * SHARE, 1000 * SHARE]);
  assert.deepEqual(sizes, [[1200, 750]], "fitted once, not every frame");
  assert.equal(blur.effects[0].bokehScale, 2 * SHARE);
  // Drawn into a picture of its own, not onto the screen, with a different shift each time.
  assert.equal((screen as THREE.WebGLRenderTarget | null)?.width, 1200);
  assert.notDeepEqual([views[0]!.offsetX, views[0]!.offsetY], [views[1]!.offsetX, views[1]!.offsetY]);
  assert.equal(camera.view?.enabled ?? false, false);
  // Each frame ends with the full-size picture on the screen.
  assert.equal(into.at(-1), null);
  assert.equal(into.at(-2)?.width, 1600);

  undo();
  assert.equal(composer.render, own);
  assert.deepEqual([composer.inputBuffer.width, composer.inputBuffer.height], [1600, 1000]);
  assert.equal(blur.effects[0].bokehScale, 2);
  composer.render(0.016);
  assert.equal(screen, null, "straight onto the screen again");
});
