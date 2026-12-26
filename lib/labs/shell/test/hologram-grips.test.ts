import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { handMesh, posedVertices, type HandMesh } from "@/app/ui/labs/shell/hands/fit";
import { handInTool } from "@/app/ui/labs/shell/hands/grips";
import { HOLOGRAM_GRIPS } from "@/app/ui/labs/shell/hologram/grips";

// The measured hand fit for what's carried at the hologram table (docs/labs/lab-framework.md
// §9; the shared equipment's is lib/labs/titration/test/hand-fit.test.ts):
// the real glove, posed and placed as the lab does it, goes no more than half
// a millimeter into the thing and touches it.

let hand: HandMesh;
before(async () => {
  const buf = readFileSync(new URL("../../../../public/labs/hands/right.glb", import.meta.url));
  const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject));
  hand = handMesh(gltf.scene);
});

for (const { grip, solid } of HOLOGRAM_GRIPS) {
  test(`hand fit: ${grip.tool}.${grip.family}`, () => {
    const { q, wrist } = handInTool(grip);
    let deepest = Infinity;
    let where = "";
    let thumb = Infinity;
    let fingers = Infinity;
    posedVertices(hand, grip.pose, grip.holdCurl).forEach((v, i) => {
      const d = 1000 * solid(v.applyQuaternion(q).add(wrist));
      if (d < deepest) [deepest, where] = [d, hand.finger[i]];
      if (hand.finger[i].startsWith("thumb")) thumb = Math.min(thumb, d);
      else fingers = Math.min(fingers, d);
    });
    assert.ok(deepest >= -0.5, `${where} is ${(-deepest).toFixed(2)} mm inside`);
    assert.ok(thumb <= 0.7 && fingers <= 0.5, `thumb ${thumb.toFixed(2)} mm and fingers ${fingers.toFixed(2)} mm away`);
  });
}
