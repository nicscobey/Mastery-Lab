import assert from "node:assert/strict";
import { test } from "node:test";
import { logEvent, recordTrial, startAttempt } from "../attempt";
import { concordantSet, freePlayReport } from "../report";

// Unknown 0.0960 M: equivalence at 24.00 mL.
const base = () => startAttempt({ unknown: { concentrationM: 0.096, seed: 1 }, mode: "free_play", attemptId: "f" });

test("concordant set: the largest group within 0.10 mL", () => {
  assert.deepEqual(concordantSet([24.0, 24.05, 24.4]), [24.0, 24.05]);
  assert.deepEqual(concordantSet([24.0, 24.1, 24.05]), [24.0, 24.05, 24.1]);
  assert.deepEqual(concordantSet([23.5, 24.0, 24.5]), []);
  assert.deepEqual(concordantSet([24.0]), []);
});

test("free play report: readings, titres, overshoot, agreement and the unknown", () => {
  let r = base();
  r = recordTrial(r, { trial: 1, rough: true, initialReadingML: 0.4, finalReadingML: 25.1 });
  r = recordTrial(r, { trial: 2, initialReadingML: 0.0, finalReadingML: 24.0 });
  r = logEvent(r, "record_reading", { trial: 3, field: "finalReadingML", flaskML: 24.15, equivalenceML: 24 });
  r = recordTrial(r, { trial: 3, initialReadingML: 0.1, finalReadingML: 24.15 });
  r = recordTrial(r, { trial: 4, initialReadingML: 0.0 });
  const report = freePlayReport(r);
  assert.deepEqual(
    report.trials.map((t) => [t.name, t.titreML, t.overshootML]),
    [
      ["the rough trial", 24.7, 0.7],
      ["trial 1", 24.0, 0],
      ["trial 2", 24.05, 0.15],
      ["trial 3", null, null],
    ],
  );
  assert.equal(report.spreadML, 0.05, "the rough trial is left out");
  assert.deepEqual(report.concordant, [24.0, 24.05]);
  assert.equal(report.meanML, 24.03);
  assert.equal(report.equivalenceML, 24);
  assert.equal(report.unknownM, 0.096);
});

test("free play report: nothing finished yet", () => {
  const report = freePlayReport(base());
  assert.deepEqual(report.trials, []);
  assert.equal(report.spreadML, null);
  assert.equal(report.meanML, null);
});
