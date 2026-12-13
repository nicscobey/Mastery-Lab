import { goldenRun } from "@/lib/labs/core/golden";
import { currentStep } from "@/lib/labs/core/steps";
import { METALS } from "../../constants";
import { balanceShows, densityModel, initialBench, levelML, type Mode } from "../../model";
import { randomize } from "../../randomize";
import { ANSWER_IDS, QUESTIONS, ownResults, type AnswerValue, type DensityRecord } from "../../scoring";
import { STEPS } from "../../steps";

// A student at the density bench, for golden runs: each step done the way a
// careful student does it, with hooks for the mistakes a run makes.

const round1 = (n: number) => Math.round(n * 10) / 10;

export function densityBench(seed: number, mode: Mode = "guided") {
  const r = randomize(seed);
  const run = goldenRun(densityModel, initialBench(r, mode));
  const settle = () => run.wait(1.2, null);
  /** Read the balance once it's steady (what it shows). */
  const mass = () => {
    settle();
    return balanceShows(run.state).showing;
  };
  /** The cylinder, read to 0.1 mL at eye level. */
  const level = () => round1(levelML(run.state));
  const step = () => STEPS[currentStep(STEPS, run.state)]?.id ?? "done";

  /** Mass sample n: boat on, tare, sample in, settle, record. */
  function massSample(n: number, o: { tare?: boolean } = {}) {
    run.must({ type: "boat", on: true });
    settle();
    if (o.tare !== false) run.must({ type: "tare" });
    run.must({ type: "to_balance", sample: n });
    return mass();
  }
  /** The true level, unrounded (for runs that misread on purpose). */
  const trueLevel = () => levelML(run.state);
  /** Empty the cylinder, dry the last sample, refill to about `mL` from the beaker. */
  function refill(dry: number, mL = 45) {
    run.must({ type: "empty" });
    run.must({ type: "dry", sample: dry });
    run.must({ type: "pour", mL });
  }
  return { r, run, settle, mass, level, trueLevel, step, massSample, refill };
}

/** Right answers from the student's own data, with units and the precision asked for. */
export function rightAnswers(record: Pick<DensityRecord, "rows">, metal: string): Record<string, AnswerValue> {
  const own = ownResults(record.rows);
  const named = METALS.findIndex((m) => m.id === metal);
  const out: Record<string, AnswerValue> = {};
  own.volumes.forEach((v, n) => (out[ANSWER_IDS.volume(n)] = `${v!.toFixed(1)} mL`));
  own.densities.forEach((d, n) => (out[ANSWER_IDS.density(n)] = `${d!.toPrecision(3)} g/mL`));
  out[ANSWER_IDS.average] = `${own.average!.toPrecision(3)} g/cm³`;
  out[ANSWER_IDS.metal] = named;
  const pe = (Math.abs(own.average! - METALS[named].density) / METALS[named].density) * 100;
  out[ANSWER_IDS.percentError] = `${pe.toPrecision(2)} %`;
  for (const q of QUESTIONS) out[q.id] = q.correct;
  return out;
}
