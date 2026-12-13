import { DROP_ML } from "../../constants";
import { readingOf } from "../../model";
import { ANSWER_IDS } from "../../scoring";
import { followSalty, handIn, recordOf, rightAnswers, rightChoices, titration } from "./harness";

// Titration's golden runs: a perfect guided run, a typical one with listed
// mistakes, and a free-play run. golden.test.ts checks what each scores.

/** Everything right: follows Salty, reads exactly, stops at the endpoint, right answers. */
export function perfectRun(unknownM = 0.1037) {
  const t = titration("guided", unknownM);
  followSalty(t);
  const answers = { ...rightAnswers(recordOf(t)), ...rightChoices() };
  return { t, ...handIn(t, answers) };
}

/**
 * A typical student, and what each mistake costs:
 * - tries the stopcock twice before the rough trial's first reading, when it isn't time (Technique −5: the first is free);
 * - types trial 1's initial reading wrong twice before getting it (Readings −2: the attempt's first misread is free);
 * - overshoots trial 2 by 6 drops (Results −2: 0.30 mL past, over the 0.20 mL allowed);
 * - gives the concentration to 4 significant figures (Calculations −1);
 * - gets Salty's overshoot question wrong (Calculations −2.5).
 * Expected: 87.5.
 */
export function typicalRun(unknownM = 0.096) {
  const t = titration("guided", unknownM);
  followSalty(t, {
    "initial-1": (x) => {
      if (x.run.refusals.length) return;
      x.act({ type: "stopcock", open: 0.3 });
      x.wait(2);
      x.act({ type: "stopcock", open: 0.3 });
    },
    "initial-2": (x) => {
      if (x.bench.trials.some((r) => r.trial === 2)) return;
      x.look("monitor");
      x.record(readingOf(x.bench) + 0.2);
      x.record(readingOf(x.bench) + 0.3);
    },
    "titrate-3": (x) => {
      x.titrate(6);
      return true;
    },
  });
  const right = rightAnswers(recordOf(t));
  const concentration = Number(right[ANSWER_IDS.concentration].split(" ")[0]);
  const answers = { ...right, [ANSWER_IDS.concentration]: `${concentration.toPrecision(4)} M`, ...rightChoices(), "q-overshoot": 1 };
  return { t, ...handIn(t, answers) };
}

/**
 * Free play: no Salty, no score. Fills the burette, sets it on the scale,
 * a rough trial, then two careful ones (New trial refills), recording each.
 */
export function freePlayRun(unknownM = 0.112) {
  const t = titration("free_play", unknownM);
  const reading = () => t.record();
  t.must({ type: "goggles" });
  t.must({ type: "fill", aboveDrops: -12 });
  t.runOut(0.3, (b) => readingOf(b) >= 0.5);
  reading();
  t.must({ type: "pipette" });
  t.must({ type: "indicator", id: "phenolphthalein" });
  // The rough trial: a stream, well past the endpoint.
  t.runOut(1, (b) => b.landedDrops * DROP_ML >= t.equivalenceML + 1);
  reading();
  t.must({ type: "calculate" });
  for (let i = 0; i < 2; i += 1) {
    t.must({ type: "new_trial" });
    reading();
    t.must({ type: "indicator", id: "phenolphthalein" });
    t.titrate(i);
    reading();
    t.must({ type: "calculate" });
  }
  return { t, record: recordOf(t) };
}
