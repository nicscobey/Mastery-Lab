import { goldenRun } from "@/lib/labs/core/golden";
import { CARBONATE_G, ratioIndex, variantById } from "../../constants";
import { balanceShows, feel, initialBench, looksDry, reacting, scoopedG, stoichiometryModel, type Bench, type DishAt, type Mode } from "../../model";
import { randomize } from "../../randomize";
import { ANSWER_IDS, QUESTIONS, ownResults, type AnswerValue, type StoichRecord } from "../../scoring";
import { STEPS, stepOf } from "../../steps";

// A student at the stoichiometry bench, for golden runs: each step done the
// way a careful student does it, with hooks for a run's mistakes.

export function stoichBench(seed: number, mode: Mode = "guided") {
  const r = randomize(seed);
  const run = goldenRun(stoichiometryModel, initialBench(r, mode), { dt: 0.5 });
  const settle = () => run.wait(1.2, null);
  /** Read the balance once it's steady (what it shows). */
  const mass = () => {
    settle();
    return balanceShows(run.state).showing;
  };
  const step = () => STEPS[stepOf(run.state)]?.id ?? "done";
  const move = (to: DishAt) => run.must({ type: "move_dish", to, tongs: feel(run.state.tempC) !== "cool" });
  /** Scoop until the carbonate is in the aimed range. */
  function scoopIn() {
    while (scoopedG(run.state) < CARBONATE_G.aimMin) run.must({ type: "scoop" });
    while (scoopedG(run.state) > CARBONATE_G.aimMax) run.must({ type: "unscoop" });
  }
  /** Squeeze one at a time until a squeeze no longer fizzes (and one more, to see it). */
  function acidToEnd() {
    while (reacting(run.state) || run.state.acidMol === 0) run.must({ type: "squeeze", squeezes: 1 });
    run.must({ type: "squeeze", squeezes: 1 });
  }
  /** Heat on `setting` until it looks dry (and `extra` seconds more), then the plate off. */
  function boilDry(setting: "low" | "medium" | "high" = "medium", extra = 0) {
    run.must({ type: "plate", setting });
    run.wait(1200, null, looksDry);
    if (extra) run.wait(extra, null);
    run.must({ type: "plate", setting: "off" });
  }
  /** Heat the dry dish for `seconds` on Medium. */
  function heatAgain(seconds = 120) {
    run.must({ type: "plate", setting: "medium" });
    run.wait(seconds + 0.25, null);
    run.must({ type: "plate", setting: "off" });
  }
  const coolOnMat = () => {
    move("mat");
    run.wait(600, null, (b: Bench) => feel(b.tempC) === "cool");
  };
  const weighDry = () => {
    move("balance");
    run.must({ type: "record_mass", field: "dry", typedG: mass() });
  };
  return { r, run, settle, mass, step, move, scoopIn, acidToEnd, boilDry, heatAgain, coolOnMat, weighDry };
}

/** Right answers from the student's own data, with units and 3 significant figures. */
export function rightAnswers(record: Pick<StoichRecord, "rows">, variant: string): Record<string, AnswerValue> {
  const v = variantById(variant)!;
  const own = ownResults(record.rows, v.id);
  const out: Record<string, AnswerValue> = {};
  const moles = Number(own.molesCarbonate!.toPrecision(3));
  out[ANSWER_IDS.molesCarbonate] = `${moles.toPrecision(3)} mol`;
  out[ANSWER_IDS.ratio] = ratioIndex(v);
  const salt = Number((moles * v.saltPer).toPrecision(3));
  out[ANSWER_IDS.molesSalt] = `${salt.toPrecision(3)} mol`;
  const theo = Number((salt * 58.44).toPrecision(3));
  out[ANSWER_IDS.theoretical] = `${theo.toPrecision(3)} g`;
  out[ANSWER_IDS.percentYield] = `${((own.saltG! / theo) * 100).toPrecision(3)} %`;
  for (const q of QUESTIONS) out[q.id] = q.correct;
  return out;
}
