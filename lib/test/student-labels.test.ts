import assert from "node:assert/strict";
import test from "node:test";
import {
  attentionReason,
  extraTimeLabel,
  lastAnswersLabel,
  neighbors,
  relativeDay,
  rosterOrder,
  skillsProficientLabel,
} from "../student-labels";

test("relativeDay: today, yesterday, days ago, then a date; not yet without activity", () => {
  const now = new Date(2026, 11, 10, 9, 0);
  assert.equal(relativeDay(null, now), "Not yet");
  assert.equal(relativeDay(new Date(2026, 11, 10, 0, 5).toISOString(), now), "Today");
  assert.equal(relativeDay(new Date(2026, 11, 9, 23, 55).toISOString(), now), "Yesterday");
  assert.equal(relativeDay(new Date(2026, 11, 4, 12, 0).toISOString(), now), "6 days ago");
  assert.equal(relativeDay(new Date(2026, 10, 20, 12, 0).toISOString(), now), "Nov 20");
  assert.equal(relativeDay(new Date(2026, 11, 10, 18, 0).toISOString(), now), "Today", "later today (clock skew) is today");
});

test("extraTimeLabel: none below or at 1x", () => {
  assert.equal(extraTimeLabel(null), null);
  assert.equal(extraTimeLabel(1), null);
  assert.equal(extraTimeLabel(1.5), "1.5×");
  assert.equal(extraTimeLabel(2), "2×");
  assert.equal(extraTimeLabel(1.25), "1.25×");
});

test("skill counts in words", () => {
  assert.equal(skillsProficientLabel(3, 5), "3 of 5 proficient");
  assert.equal(skillsProficientLabel(0, 0), "No skills yet");
  assert.equal(lastAnswersLabel(7, 10), "7 of 10");
  assert.equal(lastAnswersLabel(0, 0), "—");
});

test("attentionReason names the practice", () => {
  assert.equal(
    attentionReason("Struggling: 7 of the last 20 right", "Moles practice"),
    "Struggling in Moles practice: 7 of the last 20 right",
  );
  assert.equal(attentionReason("Left 2 questions mid-question", "Moles practice"), "Left 2 questions mid-question in Moles practice");
  assert.equal(attentionReason("Consistently very fast over 40 answers", null), "Consistently very fast over 40 answers");
});

test("rosterOrder: needs attention first, then by name; neighbors at the ends", () => {
  const rows = [
    { name: "Zoe", attention: [] },
    { name: "Ana", attention: [] },
    { name: "Max", attention: ["Struggling"] },
  ];
  const order = rosterOrder(rows).map((r) => r.name);
  assert.deepEqual(order, ["Max", "Ana", "Zoe"]);
  assert.deepEqual(neighbors(order, (n) => n === "Max"), { previous: null, next: "Ana" });
  assert.deepEqual(neighbors(order, (n) => n === "Ana"), { previous: "Max", next: "Zoe" });
  assert.deepEqual(neighbors(order, (n) => n === "Nobody"), { previous: null, next: null });
});
