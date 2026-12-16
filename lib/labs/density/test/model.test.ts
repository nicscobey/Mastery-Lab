import assert from "node:assert/strict";
import { test } from "node:test";
import { BALANCE, BOAT_G, CYLINDER, METALS, SAMPLE_VOLUME, SPLASH_ML, START_WATER } from "../constants";
import { balanceShows, levelML } from "../model";
import { randomize } from "../randomize";
import { densityBench } from "./golden/harness";

test("randomize: same seed, same bench; samples fit the balance and the cylinder", () => {
  assert.deepEqual(randomize(7), randomize(7));
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = randomize(seed);
    const metal = METALS.find((m) => m.id === r.metal)!;
    assert.ok(r.startWaterML >= START_WATER.min && r.startWaterML <= START_WATER.max);
    for (const s of r.samples) {
      assert.ok(s.massG + BOAT_G <= BALANCE.capacityG, "fits the balance with the boat");
      assert.ok(s.volumeML >= SAMPLE_VOLUME.min * 0.99 && s.volumeML <= SAMPLE_VOLUME.max * 1.01);
      assert.ok(Math.abs(s.massG / s.volumeML - metal.density) / metal.density < 0.01, "density within 1 %");
    }
    assert.ok(START_WATER.max + SAMPLE_VOLUME.max * 1.01 <= CYLINDER.capacityML, "never overflows on one sample");
  }
});

test("guided: hands-on steps wait for goggles", () => {
  const { run } = densityBench(3);
  assert.equal(run.act({ type: "to_balance", sample: 0 }), "no_goggles");
  assert.equal(run.act({ type: "slide", sample: 0, tilted: true }), "no_goggles");
  assert.equal(run.events.filter((e) => e.type === "no_goggles").length, 2);
  run.must({ type: "goggles" });
  run.must({ type: "boat", on: true });
});

test("balance: settles before it can be read or tared; taking the boat off clears the tare", () => {
  const b = densityBench(3);
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "boat", on: true });
  assert.equal(balanceShows(run.state).steady, false);
  assert.equal(run.act({ type: "tare" }), "not_steady");
  b.settle();
  assert.equal(balanceShows(run.state).showing, BOAT_G);
  run.must({ type: "tare" });
  b.settle();
  assert.equal(balanceShows(run.state).showing, 0);
  run.must({ type: "to_balance", sample: 0 });
  assert.equal(run.act({ type: "record_mass", sample: 0, typedG: b.r.samples[0].massG }), "not_steady");
  assert.equal(b.mass(), b.r.samples[0].massG);
  run.must({ type: "boat", on: false });
  assert.equal(run.state.tareG, 0);
  run.must({ type: "boat", on: true });
  b.settle();
  assert.equal(balanceShows(run.state).showing, BOAT_G, "boat on again: the tare must be redone");
});

test("guided: a mass with the boat in it is refused (not tared), and the record stays empty", () => {
  const b = densityBench(5);
  b.run.must({ type: "goggles" });
  const g = b.massSample(0, { tare: false });
  assert.equal(b.run.act({ type: "record_mass", sample: 0, typedG: g }), "not_tared");
  assert.equal(b.run.state.rows[0].massG, null);
  assert.equal(b.run.events.at(-1)!.type, "not_tared");
});

test("guided: a mass typed off by more than 0.01 g is rejected", () => {
  const b = densityBench(5);
  b.run.must({ type: "goggles" });
  const g = b.massSample(0);
  assert.equal(b.run.act({ type: "record_mass", sample: 0, typedG: g + 0.02 }), "misread");
  b.run.must({ type: "record_mass", sample: 0, typedG: g + 0.01 });
});

test("cylinder: readings at eye level, within 0.2 mL; one sample at a time", () => {
  const b = densityBench(8);
  const { run } = b;
  run.must({ type: "goggles" });
  for (const n of [0, 1]) {
    run.must({ type: "record_mass", sample: n, typedG: b.massSample(n) });
    run.must({ type: "lift" });
  }
  assert.equal(run.act({ type: "record_volume", sample: 0, field: "initialML", typedML: b.level() }), "not_eye_level");
  run.must({ type: "view", eyeLevel: true });
  assert.equal(run.act({ type: "record_volume", sample: 0, field: "initialML", typedML: b.trueLevel() + 0.3 }), "misread");
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: b.level() });
  assert.equal(run.act({ type: "slide", sample: 1, tilted: true }), "initial_first", "sample 2 has no initial reading");
  run.must({ type: "slide", sample: 0, tilted: true });
  assert.equal(levelML(run.state), b.r.startWaterML + b.r.samples[0].volumeML);
  run.must({ type: "record_volume", sample: 1, field: "initialML", typedML: b.level() });
  assert.equal(run.act({ type: "slide", sample: 1, tilted: true }), "one_at_a_time");
  assert.equal(run.events.at(-1)!.type, "samples_together");
});

test("a dropped sample splashes: water lost, final reading refused until the trial is redone", () => {
  const b = densityBench(8);
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "record_mass", sample: 0, typedG: b.massSample(0) });
  run.must({ type: "lift" });
  run.must({ type: "view", eyeLevel: true });
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: b.level() });
  run.must({ type: "slide", sample: 0, tilted: false });
  assert.equal(run.events.at(-1)!.type, "dropped_sample");
  assert.ok(Math.abs(run.state.waterML - (b.r.startWaterML - SPLASH_ML)) < 1e-9);
  assert.equal(run.act({ type: "record_volume", sample: 0, field: "finalML", typedML: b.level() }), "splashed");
  b.refill(0);
  assert.equal(run.state.rows[0].initialML, null, "the trial's readings are cleared");
  assert.equal(run.state.rows[0].massG !== null, true, "the mass stands");
  // Redo: the sample was dried; read, slide, read.
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: b.level() });
  run.must({ type: "slide", sample: 0, tilted: true });
  run.must({ type: "record_volume", sample: 0, field: "finalML", typedML: b.level() });
});

test("guided: a wet sample can't be massed until it's dried", () => {
  const b = densityBench(9);
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "record_mass", sample: 0, typedG: b.massSample(0) });
  run.must({ type: "lift" });
  run.must({ type: "view", eyeLevel: true });
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: b.level() });
  run.must({ type: "slide", sample: 0, tilted: true });
  run.must({ type: "record_volume", sample: 0, field: "finalML", typedML: b.level() });
  run.must({ type: "empty" });
  assert.equal(run.state.samples[0].wet, true);
  // Sample 1 out of the cylinder, wet, back on the balance (to re-mass it).
  run.must({ type: "boat", on: true });
  b.settle();
  run.must({ type: "tare" });
  run.must({ type: "to_balance", sample: 0 });
  b.settle();
  assert.equal(run.act({ type: "record_mass", sample: 0, typedG: b.r.samples[0].massG }), "wet_sample");
});

test("pouring: refuses to overflow the cylinder; empty needs something in it", () => {
  const b = densityBench(2);
  const { run } = b;
  run.must({ type: "goggles" });
  assert.equal(run.act({ type: "pour", mL: CYLINDER.capacityML }), "would_overflow");
  run.must({ type: "empty" });
  assert.equal(run.act({ type: "empty" }), "no_water");
  assert.equal(run.act({ type: "slide", sample: 0, tilted: true }), "no_water");
  run.must({ type: "pour", mL: 44 });
  run.must({ type: "pour", mL: 1.5, wash: true });
  assert.deepEqual(
    run.events.filter((e) => e.type === "poured").map((e) => e.detail.from),
    ["beaker", "wash_bottle"],
  );
});

test("free play records what's typed, mistakes and all, and logs them", () => {
  const b = densityBench(2, "free_play");
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "to_balance", sample: 0 }, );
  b.settle();
  run.must({ type: "record_mass", sample: 0, typedG: 12.34 });
  assert.equal(run.state.rows[0].massG, 12.34);
  run.must({ type: "lift" });
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: 99 });
  assert.equal(run.state.rows[0].initialML, 99);
  assert.ok(run.events.some((e) => e.type === "parallax_reading"));
});

test("fill level: a sample started with the water under 30 mL or over 70 mL is logged (accepted, not refused)", () => {
  const b = densityBench(3, "free_play");
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "empty" });
  run.must({ type: "pour", mL: 25 });
  run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: 25 });
  assert.deepEqual(run.events.filter((e) => e.type === "unreadable_level").map((e) => e.detail.sample), [0]);
  run.must({ type: "pour", mL: 50 });
  run.must({ type: "record_volume", sample: 1, field: "initialML", typedML: 75 });
  assert.equal(run.events.filter((e) => e.type === "unreadable_level").length, 2);

  // Inside 30–70 mL: nothing logged.
  const ok = densityBench(3, "free_play");
  ok.run.must({ type: "goggles" });
  ok.run.must({ type: "record_volume", sample: 0, field: "initialML", typedML: ok.level() });
  assert.ok(!ok.run.events.some((e) => e.type === "unreadable_level"));
});
