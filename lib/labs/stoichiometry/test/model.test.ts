import assert from "node:assert/strict";
import { test } from "node:test";
import { isRefused } from "@/lib/labs/core/model";
import { CARBONATE_G, HOT_LIFT_G } from "../constants";
import { acidNeededMol, balanceShows, feel, hotLiftG, initialBench, scoopedG, stoichiometryModel, type Action, type Bench } from "../model";
import { randomize } from "../randomize";
import { stoichBench } from "./golden/harness";

const apply = (b: Bench, a: Action) => stoichiometryModel.apply(b, a);
const ok = (b: Bench, a: Action) => {
  const r = apply(b, a);
  assert.ok(!isRefused(r), `${a.type} refused: ${isRefused(r) ? r.refused : ""}`);
  return r.state;
};

test("randomize: the same seed gives the same attempt, and both carbonates come up", () => {
  assert.deepEqual(randomize(12), randomize(12));
  const seen = new Set(Array.from({ length: 30 }, (_, i) => randomize(i + 1).variant));
  assert.equal(seen.size, 2);
  for (let s = 1; s <= 30; s += 1) {
    const r = randomize(s);
    assert.ok(r.dishG >= 38 && r.dishG <= 46);
    assert.ok(r.stuck >= 0.01 && r.stuck <= 0.04);
    assert.ok(r.firstDamp >= 0 && r.firstDamp <= 0.03);
    // Enough scoops to reach 2.5 g.
    assert.ok(r.scoopsG.reduce((a, g) => a + g, 0) > CARBONATE_G.max);
  }
});

test("guided: goggles first, then the balance reads the dish to 0.01 g once steady", () => {
  let b = initialBench(randomize(3), "guided");
  const no = apply(b, { type: "move_dish", to: "balance", tongs: false });
  assert.ok(isRefused(no) && no.refused === "no_goggles");
  assert.deepEqual(no.events.map((e) => e.type), ["no_goggles"]);
  b = ok(b, { type: "goggles" });
  b = ok(b, { type: "move_dish", to: "balance", tongs: false });
  const early = apply(b, { type: "record_mass", field: "dish", typedG: b.r.dishG });
  assert.ok(isRefused(early) && early.refused === "not_steady");
  b = stoichiometryModel.tick(b, null, 1.5).state;
  assert.deepEqual(balanceShows(b), { steady: true, showing: b.r.dishG });
  const wrong = apply(b, { type: "record_mass", field: "dish", typedG: b.r.dishG + 0.05 });
  assert.ok(isRefused(wrong) && wrong.refused === "misread");
  b = ok(b, { type: "record_mass", field: "dish", typedG: b.r.dishG });
  assert.equal(b.rows.dishG, b.r.dishG);
});

test("guided: scoops need the dish weighed; the amount must be 1.5–2.5 g; never over 3 g", () => {
  let b = initialBench(randomize(5), "guided");
  b = ok(b, { type: "goggles" });
  b = ok(b, { type: "move_dish", to: "balance", tongs: false });
  const r = apply(b, { type: "scoop" });
  assert.ok(isRefused(r) && r.refused === "weigh_dish_first");
  b = ok(stoichiometryModel.tick(b, null, 1.5).state, { type: "record_mass", field: "dish", typedG: b.r.dishG });
  b = ok(b, { type: "scoop" });
  b = stoichiometryModel.tick(b, null, 1.5).state;
  const tooLittle = apply(b, { type: "record_mass", field: "dish_carbonate", typedG: balanceShows(b).showing });
  assert.ok(isRefused(tooLittle) && tooLittle.refused === "amount_out_of_range");
  while (!isRefused(apply(b, { type: "scoop" }))) b = ok(b, { type: "scoop" });
  assert.ok(scoopedG(b) <= CARBONATE_G.max + 1e-9);
  const last = apply(b, { type: "scoop" });
  assert.ok(isRefused(last) && last.refused === "too_much_carbonate");
});

test("acid: fizzes while carbonate is left; stops when it's used up; acid on the balance is refused in guided", () => {
  const s = stoichBench(9);
  s.run.must({ type: "goggles" });
  s.move("balance");
  s.run.must({ type: "record_mass", field: "dish", typedG: s.mass() });
  s.scoopIn();
  s.run.must({ type: "record_mass", field: "dish_carbonate", typedG: s.mass() });
  assert.equal(s.run.act({ type: "squeeze", squeezes: 1 }), "acid_on_balance");
  s.move("hotplate");
  s.run.must({ type: "squeeze", squeezes: 1 });
  assert.ok(s.run.state.fizz > 0, "it fizzes");
  const need = Math.ceil(acidNeededMol(s.run.state) / 0.0015);
  s.run.must({ type: "squeeze", squeezes: need + 1 });
  assert.equal(s.run.state.carbonateG, 0);
  s.run.must({ type: "squeeze", squeezes: 1 });
  assert.equal(s.run.state.fizz, 0, "no bubbles once it's used up");
  // Far too much acid is logged once.
  s.run.must({ type: "squeeze", squeezes: need * 2 });
  s.run.must({ type: "squeeze", squeezes: 1 });
  assert.equal(s.run.events.filter((e) => e.type === "too_much_acid").length, 1);
});

test("heat: Medium boils it dry without loss; High spatters; the dish heats and cools; a hot dish reads light", () => {
  const prep = (seed: number) => {
    const s = stoichBench(seed, "free_play");
    s.run.must({ type: "goggles" });
    s.run.must({ type: "move_dish", to: "balance", tongs: false });
    s.run.must({ type: "record_mass", field: "dish", typedG: s.mass() });
    s.scoopIn();
    s.run.must({ type: "record_mass", field: "dish_carbonate", typedG: s.mass() });
    s.run.must({ type: "move_dish", to: "hotplate", tongs: false });
    s.acidToEnd();
    return s;
  };
  const medium = prep(11);
  medium.boilDry("medium");
  assert.equal(medium.run.state.spatteredG, 0);
  assert.equal(feel(medium.run.state.tempC), "hot");
  const high = prep(11);
  high.boilDry("high");
  assert.ok(high.run.state.spatteredG > 0.01);
  assert.ok(high.run.state.saltG < medium.run.state.saltG);
  assert.equal(hotLiftG(180), HOT_LIFT_G);
  assert.equal(hotLiftG(22), 0);
  // Weighed hot, it reads low; cooled, it reads the true mass.
  medium.run.must({ type: "move_dish", to: "balance", tongs: true });
  const hot = medium.mass();
  medium.run.wait(600, null, (b) => feel(b.tempC) === "cool" && b.tempC < 23);
  const cool = medium.mass();
  assert.ok(cool - hot >= 0.015, `${hot} hot vs ${cool} cool`);
});

test("guided: no heat on High with liquid, no heating while it fizzes, tongs for a hot dish, cool before weighing", () => {
  const s = stoichBench(2);
  s.run.must({ type: "goggles" });
  s.move("balance");
  s.run.must({ type: "record_mass", field: "dish", typedG: s.mass() });
  s.scoopIn();
  s.run.must({ type: "record_mass", field: "dish_carbonate", typedG: s.mass() });
  s.move("hotplate");
  assert.equal(s.run.act({ type: "plate", setting: "medium" }), "add_acid_first");
  s.run.must({ type: "squeeze", squeezes: 1 });
  assert.equal(s.run.act({ type: "plate", setting: "medium" }), "still_fizzing");
  s.acidToEnd();
  assert.equal(s.run.act({ type: "plate", setting: "high" }), "high_spatters");
  s.boilDry("medium");
  assert.equal(s.run.act({ type: "move_dish", to: "balance", tongs: false }), "hot_by_hand");
  s.run.must({ type: "move_dish", to: "balance", tongs: true });
  s.settle();
  assert.equal(s.run.act({ type: "record_mass", field: "dry", typedG: s.mass() }), "weighed_hot");
  s.run.wait(600, null, (b) => feel(b.tempC) === "cool");
  s.run.must({ type: "record_mass", field: "dry", typedG: s.mass() });
  // The second weighing needs 2 minutes more on the plate.
  assert.equal(s.run.act({ type: "record_mass", field: "dry", typedG: s.mass() }), "heat_again_first");
});
