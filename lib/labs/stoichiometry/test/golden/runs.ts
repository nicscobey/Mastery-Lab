import type { ModelEvent } from "@/lib/labs/core/model";
import type { StoichRecord } from "../../scoring";
import { rightAnswers, stoichBench } from "./harness";

// Scripted students (docs/labs/stoichiometry-lab.md §12).

const record = (b: ReturnType<typeof stoichBench>, answers?: StoichRecord["answers"]): StoichRecord => {
  const rec: StoichRecord = { events: b.run.events as ModelEvent[], rows: b.run.state.rows, answers: {} };
  rec.answers = answers ?? rightAnswers(rec, b.r.variant);
  return rec;
};

/** Every step done right: goggles, dish, carbonate, acid to the end, Medium, tongs, cool, weigh, heat again, weigh. */
export function perfectRun(seed: number) {
  const b = stoichBench(seed);
  b.run.must({ type: "goggles" });
  b.move("balance");
  b.run.must({ type: "record_mass", field: "dish", typedG: b.mass() });
  b.scoopIn();
  b.run.must({ type: "record_mass", field: "dish_carbonate", typedG: b.mass() });
  b.move("hotplate");
  b.acidToEnd();
  b.boilDry("medium");
  b.coolOnMat();
  b.weighDry();
  // Heat again until two weighings agree (a third round if the first left damp).
  while (b.step() !== "done") {
    b.move("hotplate");
    b.heatAgain();
    b.coolOnMat();
    b.weighDry();
  }
  return { b, record: record(b) };
}

export const TYPICAL_SEED = 7;

/** A typical student: forgets goggles, tries High, grabs the hot dish, tries to weigh it hot, misreads twice, then does it right. */
export function typicalRun(seed = TYPICAL_SEED) {
  const b = stoichBench(seed);
  const mistakes: string[] = [];
  const tryIt = (a: Parameters<typeof b.run.act>[0], name: string) => {
    if (b.run.act(a) !== null) mistakes.push(name);
  };
  tryIt({ type: "move_dish", to: "balance", tongs: false }, "no goggles");
  b.run.must({ type: "goggles" });
  b.move("balance");
  const dish = b.mass();
  tryIt({ type: "record_mass", field: "dish", typedG: dish + 0.1 }, "misread");
  b.run.must({ type: "record_mass", field: "dish", typedG: dish });
  b.scoopIn();
  b.run.must({ type: "record_mass", field: "dish_carbonate", typedG: b.mass() });
  b.move("hotplate");
  b.run.must({ type: "squeeze", squeezes: 2 });
  tryIt({ type: "plate", setting: "medium" }, "still fizzing");
  b.acidToEnd();
  tryIt({ type: "plate", setting: "high" }, "high");
  b.boilDry("medium");
  tryIt({ type: "move_dish", to: "mat", tongs: false }, "hot by hand");
  b.move("mat");
  b.run.wait(10, null);
  b.move("balance");
  tryIt({ type: "record_mass", field: "dry", typedG: b.mass() }, "weighed hot");
  b.run.wait(600, null, (s) => s.tempC < 34);
  const m = b.mass();
  tryIt({ type: "record_mass", field: "dry", typedG: m - 0.2 }, "misread");
  b.run.must({ type: "record_mass", field: "dry", typedG: m });
  while (b.step() !== "done") {
    b.move("hotplate");
    b.heatAgain();
    b.coolOnMat();
    b.weighDry();
  }
  return { b, record: record(b), mistakes };
}

/** Free play: no goggles refusals aside, High heat, weighed hot, one weighing only. */
export function freePlayRun(seed: number) {
  const b = stoichBench(seed, "free_play");
  b.run.must({ type: "goggles" });
  b.run.must({ type: "move_dish", to: "balance", tongs: false });
  b.run.must({ type: "record_mass", field: "dish", typedG: b.mass() });
  b.scoopIn();
  b.run.must({ type: "record_mass", field: "dish_carbonate", typedG: b.mass() });
  b.run.must({ type: "move_dish", to: "hotplate", tongs: false });
  b.acidToEnd();
  b.boilDry("high");
  b.run.must({ type: "move_dish", to: "balance", tongs: false });
  b.run.must({ type: "record_mass", field: "dry", typedG: b.mass() });
  return { b, record: record(b) };
}
