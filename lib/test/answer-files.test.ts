import assert from "node:assert/strict";
import test from "node:test";
import { minutesLeft, questionsText, toPaperMinutes } from "../answer-files";
import { cleanAssessmentSettings } from "../clean-settings";
import { readGiven } from "../graded-answers";

test("the questions on paper, by number", () => {
  assert.equal(questionsText([12]), "Question 12");
  assert.equal(questionsText([12, 13]), "Questions 12 and 13");
  assert.equal(questionsText([12, 13, 14]), "Questions 12, 13 and 14");
});

test("time left counts up to a whole minute, and ends at 0", () => {
  assert.equal(minutesLeft(600_000, 0), 10);
  assert.equal(minutesLeft(600_000, 541_000), 1);
  assert.equal(minutesLeft(600_000, 600_000), 0);
  assert.equal(minutesLeft(600_000, 700_000), 0);
});

test("the paper setting: 1 to 120 minutes, or handed in on paper", () => {
  for (const ok of [1, 10, 120]) assert.equal(toPaperMinutes(ok), ok);
  for (const bad of [0, 121, 1.5, "10", null]) assert.equal(toPaperMinutes(bad), null);
  assert.ok(!("error" in cleanAssessmentSettings({ paper_upload_minutes: null })));
  assert.ok("error" in cleanAssessmentSettings({ paper_upload_minutes: 500 }));
});

test("a file answer is given once it has a page", () => {
  assert.deepEqual(readGiven({ files: 2 }), { files: 2 });
  assert.equal(readGiven({ files: 0 }), null);
});
