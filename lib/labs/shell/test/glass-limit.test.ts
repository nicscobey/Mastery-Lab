import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { glassArea, limitGlass, WHOLE_EVERY } from "@/app/ui/labs/shell/stage/glass-limit";

// While the view is still, what's behind the glass is drawn only round it
// (app/ui/labs/shell/stage/glass-limit.ts). The area must hold every corner
// of the glass, with room to spare, and be the whole screen when in doubt.

const camera = () => {
  const c = new THREE.PerspectiveCamera(32, 1.6, 0.01, 30);
  c.position.set(0, 0, 2);
  return c;
};
const glass = (x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.1), new THREE.MeshPhysicalMaterial({ transmission: 1 }));
  m.position.set(x, y, z);
  return m;
};
const wall = () => new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial());
const sceneOf = (...o: THREE.Object3D[]) => new THREE.Group().add(...o);

test("the area holds all the glass, with room round it, and not the rest of the screen", () => {
  const cam = camera();
  const pieces = [glass(-0.3), glass(0.1, 0.2)];
  const a = glassArea(sceneOf(wall(), ...pieces), cam)!;
  for (const g of pieces)
    for (const dx of [-0.05, 0.05])
      for (const dy of [-0.15, 0.15])
        for (const dz of [-0.05, 0.05]) {
          const p = new THREE.Vector3(dx, dy, dz).add(g.position).project(cam);
          const [x, y] = [(p.x + 1) / 2, (p.y + 1) / 2];
          assert.ok(x > a.x0 + 0.04 && x < a.x1 - 0.04 && y > a.y0 + 0.07 && y < a.y1 - 0.07, "a corner of the glass, with room");
        }
  assert.ok((a.x1 - a.x0) * (a.y1 - a.y0) < 0.6);
});

test("hidden glass and glass out of view don't count", () => {
  const cam = camera();
  const hidden = glass(0.4);
  hidden.visible = false;
  const one = glassArea(sceneOf(glass(-0.3)), cam);
  assert.deepEqual(glassArea(sceneOf(glass(-0.3), hidden, glass(5), glass(0, 0, 4)), cam), one);
});

test("the whole screen when in doubt: glass round the camera, or in many copies", () => {
  assert.equal(glassArea(sceneOf(glass(0, 0, 2)), camera()), null);
  const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ transmission: 1 }), 2);
  assert.equal(glassArea(sceneOf(glass(-0.3), many), camera()), null);
});

const behindGlass = () => new THREE.WebGLRenderTarget(800, 500, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });

test("only the picture behind the glass is limited, and undoing it puts everything back", () => {
  const asked: unknown[] = [];
  const setRenderTarget = (t: unknown) => void asked.push(t);
  const gl = { setRenderTarget } as unknown as THREE.WebGLRenderer;
  const cam = camera();
  const scene = sceneOf(glass());
  const undo = limitGlass(gl, scene, () => cam);
  const behind = behindGlass();
  const other = new THREE.WebGLRenderTarget(800, 500, { samples: 4 });
  for (const t of [behind, behind, other, null]) gl.setRenderTarget(t);
  assert.deepEqual(asked, [behind, behind, other, null]);
  assert.ok(behind.scissorTest && !other.scissorTest);
  assert.deepEqual([behind.samples, other.samples], [2, 4], "lighter, and only that one");
  const a = glassArea(scene, cam)!;
  const { x, y, z: w, w: h } = behind.scissor;
  assert.ok(x <= a.x0 * 800 && y <= a.y0 * 500 && x + w >= a.x1 * 800 && y + h >= a.y1 * 500 && w * h < 800 * 500);
  undo();
  assert.equal(gl.setRenderTarget, setRenderTarget);
});

test("the whole picture first, after the view moves or the screen changes, and every so often", () => {
  const gl = { setRenderTarget: () => {} } as unknown as THREE.WebGLRenderer;
  const cam = camera();
  limitGlass(gl, sceneOf(glass()), () => cam);
  let behind = behindGlass();
  const whole = () => {
    gl.setRenderTarget(behind);
    return !behind.scissorTest;
  };
  assert.deepEqual([whole(), whole(), whole()], [true, false, false]);
  cam.position.x += 0.05;
  assert.deepEqual([whole(), whole()], [true, false], "moved");
  cam.rotation.y += 0.02;
  assert.deepEqual([whole(), whole()], [true, false], "turned");
  cam.fov = 28;
  cam.updateProjectionMatrix();
  assert.deepEqual([whole(), whole()], [true, false], "zoomed");
  behind.setSize(900, 500);
  assert.deepEqual([whole(), whole()], [true, false], "another size");
  behind = behindGlass();
  assert.deepEqual([whole(), whole()], [true, false], "made again");
  let still = 0;
  while (!whole()) still += 1;
  assert.equal(still, WHOLE_EVERY - 1);
});
