import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { indicatorBottleAt } from "@/app/ui/labs/titration/bench-layout";
import { benchDistance, dropperDistance, handMesh, isPad, posedVertices, toHeld, type HandMesh } from "@/app/ui/labs/shell/hands/fit";
import { ACTION_TIMES, DROPPER_SEAT, GRIPS, actionKeys, smooth, type Key } from "@/app/ui/labs/titration/hand-actions";
import { DROPPER, DROPPER_PINCH_YAW, aim } from "@/app/ui/labs/shell/hands/hand-pose";

// The right hand holding the indicator dropper, measured on the real hand
// model (public/labs/titration/hands/right.glb), posed as the lab poses it:
// the thumb and index pads pinch the rubber bulb from opposite sides, the
// squeeze presses them in, nothing goes into the glass, and over the whole
// action (pick up, over the flask, squeeze, put down) no part of the glove
// goes into a bottle, the burette, the stopcock, the flask or the bench.
// e2e/30-lab-grips.spec.ts takes the pictures to look at.

let hand: HandMesh;
before(async () => {
  const buf = readFileSync(new URL("../../../../public/labs/titration/hands/right.glb", import.meta.url));
  const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) =>
    new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject),
  );
  hand = handMesh(gltf.scene);
});

const grip = GRIPS.indicator;
const mm = (m: number) => m * 1000;

/** The pads' deepest points into the bulb (mm; negative = pressed in) and where (dropper space). */
function pads(curl: number) {
  const held = toHeld(posedVertices(hand, DROPPER, curl), grip);
  const out = { thumb: { d: Infinity, at: new THREE.Vector3() }, index: { d: Infinity, at: new THREE.Vector3() } };
  held.forEach((v, i) => {
    for (const f of ["thumb", "index"] as const) {
      if (!isPad(hand.finger[i], f)) continue;
      const d = dropperDistance(v).bulb;
      if (d < out[f].d) out[f] = { d, at: v };
    }
  });
  return out;
}

test("dropper grip: holding, the thumb and index pads rest on the bulb, on opposite sides", () => {
  const { thumb, index } = pads(0.8);
  for (const [name, p] of [["thumb", thumb], ["index", index]] as const) {
    assert.ok(mm(p.d) <= 0.3 && mm(p.d) >= -1.0, `${name} pad touches the bulb (${mm(p.d).toFixed(2)} mm)`);
    assert.ok(p.at.y > 0.07 && p.at.y < 0.088, `${name} pad on the bulb's middle (y ${mm(p.at.y).toFixed(1)} mm)`);
  }
  const a = Math.atan2(thumb.at.z, thumb.at.x);
  const b = Math.atan2(index.at.z, index.at.x);
  // How far from straight across the bulb the two pads are (0 = exactly opposite).
  const apart = Math.PI - Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  assert.ok(apart < (35 * Math.PI) / 180, `pads on opposite sides (${((apart * 180) / Math.PI).toFixed(0)}° from straight across)`);
  // The bulb squashes along the line between them.
  const line = Math.atan2(index.at.z - thumb.at.z, index.at.x - thumb.at.x);
  const off = Math.abs(Math.sin(line - DROPPER_PINCH_YAW));
  assert.ok(off < Math.sin((25 * Math.PI) / 180), "DROPPER_PINCH_YAW follows the pinch");
});

test("dropper grip: the squeeze presses both pads in as far as the bulb squashes", () => {
  const { thumb, index } = pads(1);
  for (const [name, p] of [["thumb", thumb], ["index", index]] as const) {
    assert.ok(mm(p.d) <= -0.9 && mm(p.d) >= -2.2, `${name} pad pressed in (${mm(p.d).toFixed(2)} mm; the bulb squashes 1.6 mm a side)`);
  }
});

test("dropper grip: no part of the glove goes into the glass, and only the pads into the bulb", () => {
  for (const curl of [0, 0.2, 0.5, 0.8, 1]) {
    const held = toHeld(posedVertices(hand, DROPPER, curl), grip);
    held.forEach((v, i) => {
      const d = dropperDistance(v);
      const bone = hand.finger[i];
      assert.ok(Math.min(d.tube, d.collar) > -0.0004, `${bone} into the glass or collar at curl ${curl} (${mm(Math.min(d.tube, d.collar)).toFixed(2)} mm)`);
      if (!isPad(bone, "thumb") && !isPad(bone, "index")) assert.ok(d.bulb > -0.0004, `${bone} into the bulb at curl ${curl}`);
    });
  }
});

test("dropper: taken from exactly where it sits in the bottle (no jump when the hand takes it)", () => {
  // The bottle draws the same dropper model (equipment/dropper/model.tsx),
  // seated: its tip at DROPPER_SEAT, so its collar is centered 66 mm up and
  // its bulb starts at 71 mm, where the hand takes it from.
  const src = readFileSync(new URL("../../../../app/ui/labs/titration/bench-props.tsx", import.meta.url), "utf8");
  assert.match(src, /<group ref=\{top\} position=\{\[0, DROPPER_SEAT\.y - 0\.004, 0\]\}>\s*<Dropper castShadow \/>/);
  assert.equal(+(DROPPER_SEAT.y + 0.064).toFixed(4), 0.066);
  assert.equal(+(DROPPER_SEAT.y + 0.069).toFixed(4), 0.071);
});

test("adding indicator: from pick-up to put-down the glove stays out of the bottles, burette, stopcock, flask and bench", () => {
  for (const id of ["phenolphthalein", "bromothymol_blue", "methyl_orange"] as const) {
    const bottles = (["phenolphthalein", "bromothymol_blue", "methyl_orange"] as const).map((b) => indicatorBottleAt(b));
    const keys = actionKeys({ kind: "indicator", indicator: id, startedAt: 0 }, indicatorBottleAt(id));
    const held = keys.filter((k): k is Key & { pose: Exclude<Key["pose"], "idle"> } => k.pose !== "idle");
    const hand0 = aim(grip.hand.fingers, grip.hand.back);
    // As hands.tsx places the hand: it turns with what it holds; the grip puts the wrist.
    const wrist = (k: (typeof held)[number]) => {
      const q = k.pose.q.clone().multiply(hand0);
      return { q, p: grip.offset.clone().applyQuaternion(q).negate().add(k.pose.p) };
    };
    const { carry } = ACTION_TIMES.indicator;
    for (let t = held[0].t; t <= held[held.length - 1].t + 1e-9; t += 0.05) {
      let i = 0;
      while (i < held.length - 2 && t >= held[i + 1].t) i += 1;
      const a = held[i];
      const b = held[i + 1];
      const k = smooth(Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))));
      const wa = wrist(a);
      const wb = wrist(b);
      const p = wa.p.clone().lerp(wb.p, k);
      const q = wa.q.clone().slerp(wb.q, k);
      const curl = a.curl + (b.curl - a.curl) * k;
      // Before it's in the hand, the fingers close round the bottle's own dropper:
      // those moments are checked against the bench only (the fit is checked above).
      const verts = posedVertices(hand, DROPPER, curl);
      let worst = Infinity;
      let where = "";
      verts.forEach((v, n) => {
        const d = benchDistance(v.clone().applyQuaternion(q).add(p), bottles);
        if (d < worst) {
          worst = d;
          where = hand.finger[n];
        }
      });
      assert.ok(worst > -0.0005, `${id} at ${t.toFixed(2)} s: ${where} ${mm(-worst).toFixed(1)} mm into the bench or its glassware`);
      // The dropper itself, once it's out of its bottle, clears the burette and stopcock.
      if (t > carry[0] + 0.3 && t < carry[1] - 0.2) {
        const tipQ = q.clone().multiply(hand0.clone().invert());
        const tip = grip.offset.clone().applyQuaternion(q).add(p);
        for (let h = 0; h <= 0.09; h += 0.005) {
          const on = new THREE.Vector3(0, h, 0).applyQuaternion(tipQ).add(tip);
          const d = benchDistance(on, []);
          const r = h < 0.06 ? 0.0012 + (0.0016 * h) / 0.06 : 0.0078;
          assert.ok(d > r, `${id} at ${t.toFixed(2)} s: the dropper ${mm(h).toFixed(0)} mm up its length touches the glassware`);
        }
      }
    }
  }
});
