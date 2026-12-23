// Hand-in settings helpers (lib/hand-in/settings.ts) and plain errors (lib/hand-in/errors.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { plainError } from "../errors";
import { cleanRubric, handInStatusTag, parseHandInTab, pointsText, settingsSummary } from "../settings";

test("rubric rows are tidied, and each problem is said plainly", () => {
  assert.deepEqual(cleanRubric([{ title: "  Shows   work ", points: 4 }, { title: "Right answer", points: 6.5 }]), [
    { title: "Shows work", points: 4 },
    { title: "Right answer", points: 6.5 },
  ]);
  assert.deepEqual(cleanRubric([]), []);
  assert.equal(cleanRubric([{ title: "", points: 2 }]), "Give each rubric row a name.");
  assert.equal(cleanRubric([{ title: "A", points: 0 }]), "Rubric points must be more than 0 and at most 1000.");
  assert.equal(cleanRubric([{ title: "A", points: 1.005 }]), "Rubric points must be more than 0 and at most 1000.");
  assert.equal(cleanRubric([{ title: "A", points: 600 }, { title: "B", points: 600 }]), "The rubric's points can add up to at most 1000.");
  assert.equal(cleanRubric(Array.from({ length: 21 }, () => ({ title: "A", points: 1 }))), "A rubric can have at most 20 rows.");
  assert.equal(cleanRubric("rows"), "Reload the page and try again.");
});

test("tabs, status and summary lines", () => {
  assert.equal(parseHandInTab("results", false), "results");
  assert.equal(parseHandInTab("nope", false), "instructions");
  assert.equal(parseHandInTab(undefined, true), "periods");
  assert.equal(handInStatusTag(0), "Draft");
  assert.equal(handInStatusTag(2), "Assigned · 2 periods");
  assert.equal(pointsText(1), "1 point");
  assert.equal(pointsText(12.5), "12.5 points");
  assert.equal(settingsSummary(10, [], "class", "normal", ["photo", "pdf"]), "10 points · no rubric · photos and PDF files · photo check Normal (class setting)");
  assert.equal(settingsSummary(7, [{ title: "A", points: 7 }], "off", "normal", ["word"]), "7 points · rubric of 1 row · Word files");
});

test("database errors become plain messages", () => {
  assert.deepEqual(plainError({ code: "55000", message: "mastery_lab: hand-ins for this are closed" }), { error: "Hand-ins for this are closed.", retry: false });
  assert.equal(plainError({ code: "42501", message: "denied" }).error, "You don't have permission to do that. Reload the page and try again.");
  assert.deepEqual(plainError({ code: "08006", message: "connection" }), { error: "Couldn't save. Check your connection and try again.", retry: true });
});
