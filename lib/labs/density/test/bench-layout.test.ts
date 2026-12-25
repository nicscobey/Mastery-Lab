import assert from "node:assert/strict";
import { test } from "node:test";
import { SAMPLE_GAP, SPOTS, dishSpot, sampleSpot } from "@/app/ui/labs/density/bench-layout";
import { ACTION_SHOTS, ACTION_TIMES, RUNNING, SPLASH, type DensityActionKind } from "@/app/ui/labs/density/density-actions";
import { BALANCE } from "@/app/ui/labs/equipment/balance/index";
import { BEAKER_250 } from "@/app/ui/labs/equipment/beaker/index";
import { CYLINDER_100 } from "@/app/ui/labs/equipment/graduated-cylinder/index";
import { ROD_R } from "@/app/ui/labs/equipment/metal-sample/index";
import { SAMPLE_DISH } from "@/app/ui/labs/equipment/sample-dish/index";
import { WASH_BOTTLE } from "@/app/ui/labs/equipment/wash-bottle/index";
import { initialBench } from "../model";
import { randomize } from "../randomize";

// Where things stand on the density bench, and when its hands' actions happen.

test("the samples stand side by side, 1 to 3 from the left, apart, and inside the dish", () => {
  const bench = initialBench(randomize(7), "guided");
  const spots = [0, 1, 2].map((i) => sampleSpot(bench, i));
  assert.ok(spots[0].x < spots[1].x && spots[1].x < spots[2].x);
  assert.ok(new Set(spots.map((s) => s.z)).size === 1, "none behind another");
  assert.ok(SAMPLE_GAP > 4 * ROD_R, "a finger's room between them");
  for (const i of [0, 2]) assert.ok(Math.abs(dishSpot(i).x - SPOTS.dish.x) + ROD_R < SAMPLE_DISH.r - 0.012, "on the flat of the dish");
});

test("nothing on the bench stands in anything else", () => {
  // Each thing's footprint, as half its width and depth.
  const feet: Record<string, [number, number]> = {
    balance: [BALANCE.w / 2, BALANCE.d / 2],
    dish: [SAMPLE_DISH.r, SAMPLE_DISH.r],
    cylinder: [CYLINDER_100.foot.r, CYLINDER_100.foot.r],
    beaker: [BEAKER_250.rOuter, BEAKER_250.rOuter],
    washBottle: [WASH_BOTTLE.r, WASH_BOTTLE.r],
    towel: [0.1, 0.075],
    goggles: [0.08, 0.07],
    carried: [BALANCE.boat.size / 2, BALANCE.boat.size / 2],
    sink: [0.06, 0.06],
  };
  const names = Object.keys(SPOTS) as (keyof typeof SPOTS)[];
  assert.deepEqual([...names].sort(), Object.keys(feet).sort(), "every spot is checked");
  for (const [i, a] of names.entries()) {
    for (const b of names.slice(i + 1)) {
      const apart = Math.abs(SPOTS[a].x - SPOTS[b].x) >= feet[a][0] + feet[b][0] || Math.abs(SPOTS[a].z - SPOTS[b].z) >= feet[a][1] + feet[b][1];
      assert.ok(apart, `${a} and ${b}`);
    }
  }
});

test("water runs while the hand holds what it runs from, and the level changes once it has started", () => {
  for (const [kind, runs] of Object.entries(RUNNING) as [DensityActionKind, [number, number][]][]) {
    const { carry, commit } = ACTION_TIMES[kind];
    for (const [from, to] of runs) assert.ok(from >= carry[0] && to <= carry[1] && from < to, kind);
    assert.ok(commit >= runs[0][0] && commit <= runs.at(-1)![1], `${kind}: the level changes while it runs`);
  }
});

test("the camera is back at the bench before each action ends", () => {
  for (const [kind, shots] of Object.entries(ACTION_SHOTS) as [DensityActionKind, [number, number, string][]][]) {
    for (const [from, to] of shots) assert.ok(from < to && to < ACTION_TIMES[kind].end, kind);
  }
});

test("a dropped sample's splash is over before the action is (or it would vanish in the air)", () => {
  assert.ok(ACTION_TIMES.drop.commit + SPLASH.after + SPLASH.lasts <= ACTION_TIMES.drop.end);
});
