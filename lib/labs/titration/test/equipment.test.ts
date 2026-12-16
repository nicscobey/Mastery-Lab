import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { UNDER } from "@/app/ui/labs/titration/bench-layout";
import { EQUIPMENT } from "@/app/ui/labs/equipment/index";
import { DROPPER_LEAN, DROPPER_OVER, DROPPER_SEAT, GRIPS } from "@/app/ui/labs/titration/hand-actions";
import { FLASK_RIM_Y, TILE_TOP } from "@/app/ui/labs/titration/geometry";
import { VERB_IDS } from "@/lib/labs/core/verbs";

// The equipment library (docs/labs/lab-framework.md §8): each piece declares
// its grips, ports, controls and verbs, has its folder (model, declaration,
// README), and the lab uses those declarations, not numbers of its own.

const close = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceTo(b) < 1e-12;

test("equipment: every piece has its folder, a model and a README", () => {
  for (const e of EQUIPMENT) {
    const dir = new URL(`../../../../app/ui/labs/equipment/${e.id}/`, import.meta.url);
    for (const f of ["model.tsx", "index.ts", "README.md"]) assert.ok(existsSync(new URL(f, dir)), `${e.id}/${f}`);
    for (const v of e.verbs) assert.ok(VERB_IDS.includes(v), `${e.id}: ${v} is a shared verb`);
  }
  assert.deepEqual(EQUIPMENT.map((e) => e.id).sort(), ["balance", "beaker", "burette", "dropper", "flask", "goggles", "graduated-cylinder", "metal-sample", "pipette", "reagent-bottle", "sample-dish", "wash-bottle"]);
});

test("equipment: the dropper goes over the flask's declared mouth, where it always went", () => {
  const flask = EQUIPMENT.find((e) => e.id === "flask")!;
  // Before the flask declared its mouth: 8 mm above the rim under the burette, 8 mm toward the front right.
  const toward = new THREE.Vector3(0.3, 0, 0.95).normalize();
  const before = new THREE.Vector3(0, TILE_TOP + FLASK_RIM_Y + 0.008, 0).addScaledVector(toward, 0.008);
  assert.ok(close(DROPPER_OVER, before));
  assert.ok(close(UNDER.clone().add(flask.ports.mouth), new THREE.Vector3(0, TILE_TOP + FLASK_RIM_Y, 0)));
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(toward.z, 0, -toward.x), (18 * Math.PI) / 180);
  assert.ok(DROPPER_LEAN.q.angleTo(lean) < 1e-12);
  assert.equal(DROPPER_SEAT.y, 0.002);
});

test("equipment: each action carries its tool with that tool's grip", () => {
  const grip = (id: string) => EQUIPMENT.find((e) => e.id === id)!.grips[0];
  for (const [kind, tool] of [["naoh", "reagent-bottle"], ["hcl", "pipette"], ["indicator", "dropper"], ["goggles", "goggles"]] as const) {
    const g = grip(tool);
    assert.ok(g.place.kind === "held");
    if (g.place.kind === "held") assert.ok(close(GRIPS[kind].offset, g.place.offset), `${kind} uses ${tool}'s grip`);
  }
});

test("equipment: the stopcock and swirling are declared controls", () => {
  const controls = EQUIPMENT.flatMap((e) => e.controls.map((c) => `${e.id}.${c.id}:${c.hand}`));
  assert.deepEqual(controls.sort(), ["burette.stopcock:left", "flask.swirl:right"]);
});
