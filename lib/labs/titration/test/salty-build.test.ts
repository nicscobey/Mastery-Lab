import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { buildSaltyGeometry, type SaltyGeometry } from "@/app/ui/labs/shell/salty/build";
import { pack, unpack } from "@/app/ui/labs/shell/salty/pack";

// Salty is built in a Web Worker and posted back as plain arrays
// (app/ui/labs/shell/salty/load.ts). What comes back must be the same Salty:
// every geometry, attribute, morph target and bound, and shared attributes
// still shared. ("low" keeps the test quick; the packing is the same at every quality.)

function sameGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry, path: string) {
  assert.deepEqual(Object.keys(b.attributes).sort(), Object.keys(a.attributes).sort(), `${path}: attribute names`);
  for (const [name, attr] of Object.entries(a.attributes) as [string, THREE.BufferAttribute][]) {
    const got = b.getAttribute(name) as THREE.BufferAttribute;
    assert.equal(got.itemSize, attr.itemSize, `${path}.${name}: item size`);
    assert.equal(got.normalized, attr.normalized, `${path}.${name}: normalized`);
    assert.equal(got.array.constructor, attr.array.constructor, `${path}.${name}: array type`);
    assert.deepEqual(Array.from(got.array), Array.from(attr.array), `${path}.${name}: values`);
  }
  assert.deepEqual(b.index ? Array.from(b.index.array) : null, a.index ? Array.from(a.index.array) : null, `${path}: index`);
  assert.deepEqual(Object.keys(b.morphAttributes), Object.keys(a.morphAttributes), `${path}: morph names`);
  for (const [name, list] of Object.entries(a.morphAttributes) as [string, THREE.BufferAttribute[]][]) {
    const got = (b.morphAttributes as Record<string, THREE.BufferAttribute[]>)[name];
    assert.equal(got.length, list.length, `${path}: ${name} morph count`);
    list.forEach((m, i) => assert.deepEqual(Array.from(got[i].array), Array.from(m.array), `${path}: ${name} morph ${i}`));
  }
  assert.equal(b.morphTargetsRelative, a.morphTargetsRelative, `${path}: morph mode`);
  assert.deepEqual(b.groups, a.groups, `${path}: groups`);
  assert.deepEqual(b.drawRange, a.drawRange, `${path}: draw range`);
  assert.deepEqual(b.boundingSphere?.toJSON?.() ?? b.boundingSphere, a.boundingSphere?.toJSON?.() ?? a.boundingSphere, `${path}: bounding sphere`);
}

function compare(a: unknown, b: unknown, path: string): number {
  if (a instanceof THREE.BufferGeometry) {
    assert.ok(b instanceof THREE.BufferGeometry, `${path}: a geometry`);
    sameGeometry(a, b, path);
    return 1;
  }
  if (a instanceof THREE.Vector3 || a instanceof THREE.Vector2 || a instanceof THREE.Color) {
    assert.equal(b?.constructor, a.constructor, `${path}: type`);
    assert.deepEqual((b as THREE.Vector3).toArray(), a.toArray(), path);
    return 0;
  }
  if (typeof a === "function") return 0;
  if (Array.isArray(a)) {
    assert.ok(Array.isArray(b) && b.length === a.length, `${path}: array length`);
    return a.reduce((n: number, x, i) => n + compare(x, (b as unknown[])[i], `${path}[${i}]`), 0);
  }
  if (a && typeof a === "object") {
    let n = 0;
    for (const [k, x] of Object.entries(a)) n += compare(x, (b as Record<string, unknown>)[k], `${path}.${k}`);
    return n;
  }
  assert.equal(b, a, path);
  return 0;
}

test("Salty survives the trip from the worker: the same geometry, attributes shared as before", () => {
  const direct = buildSaltyGeometry("low", "plush");
  // The worker builds its own copy; packing transfers (empties) its arrays.
  const { packed, transfer } = pack(buildSaltyGeometry("low", "plush"));
  assert.ok(transfer.length > 20, "the arrays are transferred, not copied");
  assert.equal(new Set(transfer).size, transfer.length, "each buffer listed once (transferring one twice throws)");
  const back = unpack<SaltyGeometry>(structuredClone(packed));
  const geometries = compare(direct, back, "salty");
  assert.ok(geometries >= 30, `every part came back (${geometries} geometries)`);
  // The plush body's paws and the head's expressions (morph targets) are there.
  assert.equal(back.plush?.paws.length, 2);
  assert.ok(Object.keys(back.head.morphAttributes).length > 0);
});

test("strand fur's shells still share the skin's attributes after the trip", () => {
  const { packed } = pack(buildSaltyGeometry("low", "strands"));
  const back = unpack<SaltyGeometry>(packed);
  assert.ok(back.body);
  assert.equal(back.body.shells.getAttribute("position"), back.body.skin.getAttribute("position"));
});

test("anything the packer doesn't know is refused, not dropped", () => {
  assert.throws(() => pack({ mesh: new THREE.Mesh() }), /Can't pack geometry\.mesh: Mesh/);
  assert.doesNotThrow(() => pack({ fn: () => 1, v: new THREE.Vector3(1, 2, 3) }));
});
