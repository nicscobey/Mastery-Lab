import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EQUIPMENT } from "@/app/ui/labs/equipment/index";
import { indicatorBottleAt } from "@/app/ui/labs/titration/bench-layout";
import { ACTION_GRIPS, actionKeys, smooth, type HandActionKind, type Key } from "@/app/ui/labs/titration/hand-actions";
import { benchDistance, handMesh, posedVertices, type HandMesh } from "@/app/ui/labs/shell/hands/fit";
import { gripKey, handInTool, type FittedGrip, type Side } from "@/app/ui/labs/shell/hands/grips";
import { forearm, reachRound } from "@/app/ui/labs/shell/hands/reach";

// The rule for every lab: the student's arms come from their own body, the
// left arm from the lower left corner of the screen and the right arm from
// the lower right (shell/hands/reach.ts), and turning the hand to do it
// never spoils a fitted grip or pushes the glove into the glassware.

let hand: HandMesh;
before(async () => {
  const buf = readFileSync(new URL("../../../../public/labs/hands/right.glb", import.meta.url));
  const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) =>
    new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject),
  );
  hand = handMesh(gltf.scene);
});

function cameraAt(pos: number[], target: number[], aspect = 1.6) {
  const c = new THREE.PerspectiveCamera(32, aspect, 0.01, 30);
  c.position.set(pos[0], pos[1], pos[2]);
  c.lookAt(target[0], target[1], target[2]);
  c.updateMatrixWorld();
  return c;
}
/** The bench view turned as far as a student can look round it. */
const turned = (yaw: number) => {
  const target = new THREE.Vector3(0.02, 0.3, -0.08);
  const off = new THREE.Vector3(0, 0.36, 2).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(target);
  return cameraAt(off.toArray(), target.toArray());
};
// The bench, looked at from each side, and each action's own shot (lab-canvas.tsx, viewFor).
const CAMERAS: Record<HandActionKind, THREE.PerspectiveCamera[]> = {
  goggles: [turned(0), turned(1.3), turned(-1.3), cameraAt([-0.34, 0.42, 0.55], [-0.47, 0.05, -0.06])],
  indicator: [turned(0), turned(1.3), turned(-1.3), cameraAt([0.12, 0.34, 0.86], [0.17, 0.11, 0.18]), cameraAt([-0.15, 0.37, 0.61], [0.05, 0.162, 0])],
  naoh: [turned(0), turned(1.3), turned(-1.3), cameraAt([-0.18, 0.46, 0.62], [-0.36, 0.1, -0.2]), cameraAt([-0.13, 1.18, 0.79], [0.05, 0.865, 0])],
  hcl: [turned(0), turned(1.3), turned(-1.3), cameraAt([-1.04, 0.87, 0.6], [-0.25, 0.34, -0.12])],
};

const placed = (g: FittedGrip, at: THREE.Vector3, q: THREE.Quaternion) => {
  const fit = handInTool(g);
  return { position: fit.wrist.clone().applyQuaternion(q).add(at), quaternion: q.clone().multiply(fit.q) };
};

test("arms: each runs from its hand to its own lower corner of the screen, whichever way the hand faces", () => {
  const out = { q: new THREE.Quaternion(), length: 0, seen: new THREE.Vector3(), show: 1, near: 1 };
  for (const aspect of [0.5, 1.6, 2.4]) {
    for (const camera of [cameraAt([0.02, 0.66, 1.92], [0.02, 0.3, -0.08], aspect), cameraAt([0, 0.27, 0.6], [-0.02, 0.15, 0], aspect)]) {
      for (const side of ["left", "right"] as Side[]) {
        for (const [x, y] of [[0, 0], [-0.6, 0.3], [0.6, 0.3], [0, 0.8], [0, -0.6]]) {
          for (const facing of [[0, 0, 0], [Math.PI, 0, 0], [0, 2, 1], [1, -1, 2]]) {
            const position = new THREE.Vector3(x, y, 0.9).unproject(camera).sub(camera.position).normalize().multiplyScalar(0.8).add(camera.position);
            const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(facing[0], facing[1], facing[2]));
            forearm(side, { position, quaternion }, 1, 1, camera, out);
            const along = new THREE.Vector3(0, 1, 0).applyQuaternion(out.q).applyQuaternion(quaternion);
            const from = position.clone().project(camera);
            const to = position.clone().addScaledVector(along, 0.05).project(camera);
            // Followed on, the arm's line leaves the screen near the corner: by the side in its lower part, or by the bottom on its own side.
            const s = side === "left" ? -1 : 1;
            const dx = (to.x - from.x) * s;
            const dy = to.y - from.y;
            assert.ok(dx > 0 && dy < 0, `${side} arm at ${x}, ${y} runs down and out to its own side`);
            const k = Math.min((1 - from.x * s) / dx, (-1 - from.y) / dy);
            assert.ok(from.x * s + dx * k > 0.8 && from.y + dy * k < -0.95, `${side} arm at ${x}, ${y} leaves by its lower corner (${(from.x * s + dx * k).toFixed(2)}, ${(from.y + dy * k).toFixed(2)})`);
          }
        }
      }
    }
  }
});

test("arms: what the hand holds stays exactly where it was as the hand turns round it", () => {
  for (const grip of Object.values(ACTION_GRIPS)) {
    for (const scale of [1, 0.44]) {
      const at = new THREE.Vector3(0.1, 0.2, 0);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.4, 1.1));
      const fit = handInTool(grip);
      const h = { position: fit.wrist.clone().multiplyScalar(scale).applyQuaternion(q).add(at), quaternion: q.clone().multiply(fit.q) };
      const carried = new THREE.Object3D();
      reachRound(grip, h, scale, 1, turned(0), carried);
      const now = new THREE.Matrix4().compose(h.position, h.quaternion, new THREE.Vector3().setScalar(scale)).multiply(new THREE.Matrix4().compose(carried.position, carried.quaternion, new THREE.Vector3(1, 1, 1)));
      const p = new THREE.Vector3();
      const r = new THREE.Quaternion();
      now.decompose(p, r, new THREE.Vector3());
      assert.ok(p.distanceTo(at) < 1e-6 && r.angleTo(q) < 1e-5, `${gripKey(grip)} moved`);
    }
  }
});

test("arms: every grip that turns still fits all the way round", () => {
  for (const e of EQUIPMENT) {
    for (const g of e.grips) {
      if (!g.turn || !e.solid) continue;
      const verts = posedVertices(hand, g.pose, g.holdCurl);
      const fit = handInTool(g);
      const through = g.turn.through ?? new THREE.Vector3();
      const min = g.turn.min ?? -Math.PI;
      const max = g.turn.max ?? Math.PI;
      for (let i = 0; i <= 8; i += 1) {
        const by = new THREE.Quaternion().setFromAxisAngle(g.turn.axis, min + ((max - min) * i) / 8);
        let deepest = Infinity;
        for (const v of verts) deepest = Math.min(deepest, e.solid(v.clone().applyQuaternion(fit.q).add(fit.wrist).sub(through).applyQuaternion(by).add(through)));
        assert.ok(deepest * 1000 > -0.5 && deepest * 1000 < 0.5, `${gripKey(g)} at turn ${i}: ${(deepest * 1000).toFixed(2)} mm`);
      }
    }
  }
});

for (const kind of Object.keys(CAMERAS) as HandActionKind[]) {
  test(`arms: turned toward the student, the glove stays out of the bench and glassware: ${kind}`, () => {
    const grip = ACTION_GRIPS[kind];
    const keys = actionKeys({ kind, indicator: "phenolphthalein", startedAt: 0 }, indicatorBottleAt("phenolphthalein"));
    const held = keys.filter((k): k is Key & { pose: Exclude<Key["pose"], "idle"> } => k.pose !== "idle" && k.pose.space === "world");
    const bottles = (["phenolphthalein", "bromothymol_blue", "methyl_orange"] as const).map((b) => indicatorBottleAt(b));
    let worst = { mm: Infinity, said: "" };
    for (const [c, camera] of CAMERAS[kind].entries()) {
      for (let t = held[0].t; t <= held[held.length - 1].t + 1e-9; t += 0.1) {
        let i = 0;
        while (i < held.length - 2 && t >= held[i + 1].t) i += 1;
        const [a, b] = [held[i], held[i + 1]];
        const k = smooth(Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))));
        const [ha, hb] = [placed(grip, a.pose.p, a.pose.q), placed(grip, b.pose.p, b.pose.q)];
        const h = { position: ha.position.lerp(hb.position, k), quaternion: ha.quaternion.slerp(hb.quaternion, k) };
        reachRound(grip, h, 1, 1, camera);
        posedVertices(hand, grip.pose, a.curl + (b.curl - a.curl) * k).forEach((v, n) => {
          const mm = benchDistance(v.applyQuaternion(h.quaternion).add(h.position), bottles) * 1000;
          if (mm < worst.mm) worst = { mm, said: `camera ${c} at ${t.toFixed(2)} s: ${hand.finger[n]} ${(-mm).toFixed(1)} mm in` };
        });
      }
    }
    assert.ok(worst.mm > -0.5, worst.said);
  });
}
