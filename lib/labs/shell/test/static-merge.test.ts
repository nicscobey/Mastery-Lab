import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { SHELL_ORDER, mergeStatic, materialSignature } from "@/app/ui/labs/shell/stage/static-merge";

// The room's pieces are joined so each frame hands the graphics card far
// fewer of them (app/ui/labs/shell/stage/static-merge.ts). What's drawn must
// be the same: every triangle in the same place, facing the same way, with
// the same material and shadows; and glass and see-through pieces apart.

const triangles = (meshes: THREE.Mesh[]) => {
  const out: string[] = [];
  const v = new THREE.Vector3();
  for (const m of meshes) {
    m.updateMatrixWorld(true);
    const p = m.geometry.attributes.position;
    const index = m.geometry.index;
    const n = index?.count ?? p.count;
    for (let i = 0; i < n; i += 3) {
      out.push([0, 1, 2].map((k) => v.fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld).toArray().map((x) => (x + 0).toFixed(4).replace("-0.0000", "0.0000")).join()).join(" "));
    }
  }
  return out.sort();
};

function room() {
  const root = new THREE.Group();
  const white = () => new THREE.MeshStandardMaterial({ color: "#eeeeee", roughness: 0.5 });
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, cast = false) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, x / 2, 0);
    mesh.rotation.y = x;
    mesh.castShadow = cast;
    parent.add(mesh);
    return mesh;
  };
  const left = new THREE.Group();
  left.userData.region = "left";
  left.position.z = 3;
  root.add(left);
  const solid = [
    add(root, new THREE.BoxGeometry(1, 2, 3), white(), 0),
    add(root, new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), white(), 1),
    add(root, new THREE.BoxGeometry(1, 1, 1), white(), 2, true),
    add(root, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#eeeeee", roughness: 0.6 }), 3),
    add(left, new THREE.BoxGeometry(1, 1, 1), white(), 4),
  ];
  const glass = add(root, new THREE.BoxGeometry(4, 0.01, 0.2), new THREE.MeshPhysicalMaterial({ transmission: 1, side: THREE.DoubleSide }), 5, true);
  glass.renderOrder = 7;
  const tinted = add(root, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.4 }), 6);
  return { root, solid, glass, tinted };
}

test("joined: the same triangles in the same places, in fewer pieces", () => {
  const { root, solid, glass, tinted } = room();
  root.updateMatrixWorld(true);
  const { meshes } = mergeStatic(root);
  assert.deepEqual(triangles(meshes), triangles([...solid, glass, tinted]));
  // 0 and 1 join (one indexed, one not); 2 casts a shadow, 3 is rougher, 4 is elsewhere.
  assert.equal(meshes.length, 4 + 2);
  assert.equal(meshes.filter((m) => m.castShadow).length, 2);
});

test("joined pieces still face outward", () => {
  const { root } = room();
  for (const m of mergeStatic(root).meshes) {
    const { position, normal } = m.geometry.attributes;
    const index = m.geometry.index;
    assert.ok(index);
    const at = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [at(position, i), at(position, i + 1), at(position, i + 2)];
      const face = b.sub(a).cross(c.sub(a)).normalize();
      assert.ok(face.dot(at(normal, i)) > 0.99);
    }
  }
});

test("glass and see-through pieces keep their own mesh, material and drawing order", () => {
  const { root, glass, tinted } = room();
  const { meshes } = mergeStatic(root);
  const g = meshes.find((m) => m.material === glass.material);
  assert.equal(g?.renderOrder, 7);
  assert.equal(g?.castShadow, true);
  assert.ok(meshes.some((m) => m.material === tinted.material));
});

test("the room's shell is drawn after the things in it, whatever is nearest", () => {
  const { root, solid } = room();
  solid[4].renderOrder = 1; // something in the room that says it's behind the rest of its part
  const orders = mergeStatic(root).meshes.filter((m) => (m.material as THREE.MeshPhysicalMaterial).transparent === false && !((m.material as THREE.MeshPhysicalMaterial).transmission > 0));
  const left = orders.filter((m) => m.renderOrder < SHELL_ORDER);
  assert.deepEqual(left.map((m) => m.renderOrder), [2]);
  assert.equal(orders.length - left.length, 3);
});

test("a long glass shelf out of view isn't drawn, though the ball round it is in view", () => {
  const root = new THREE.Group();
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(4, 0.01, 0.2), new THREE.MeshPhysicalMaterial({ transmission: 1 }));
  shelf.position.set(0, 1.5, -4);
  root.add(shelf);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  shelf.updateMatrixWorld(true);
  const [joined] = mergeStatic(root).meshes;
  assert.equal(shelf.intersectsFrustum(frustum), true);
  assert.equal(joined.intersectsFrustum(frustum), false);
  shelf.position.y = 0.5;
  assert.equal(mergeStatic(root).meshes[0].intersectsFrustum(frustum), true);
});

test("a light in with the still things is refused, not lost", () => {
  const root = new THREE.Group();
  root.add(new THREE.PointLight());
  assert.throws(() => mergeStatic(root), /PointLight/);
});

test("materials match only when everything that shows does", () => {
  const map = new THREE.Texture();
  const a = new THREE.MeshStandardMaterial({ color: "red", map });
  assert.equal(materialSignature(a), materialSignature(new THREE.MeshStandardMaterial({ color: "red", map })));
  for (const other of [{ color: "blue", map }, { color: "red" }, { color: "red", map: new THREE.Texture() }, { color: "red", map, side: THREE.DoubleSide }, { color: "red", map, toneMapped: false }])
    assert.notEqual(materialSignature(a), materialSignature(new THREE.MeshStandardMaterial(other)));
});

test("two pictures never count as the same one, even if their uuids match", () => {
  // three.js makes uuids from Math.random, which a test may fix.
  const a = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const b = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  b.map!.uuid = a.map!.uuid;
  assert.notEqual(materialSignature(a), materialSignature(b));
});
