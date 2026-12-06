// Offering review objective changes to its classes (docs/review-classes-design.md §3).
import test from "node:test";
import assert from "node:assert/strict";
import { additionOptions, removalOptions, type SyncClass } from "../objective-sync";

const cls = (over: Partial<SyncClass> & { label: string }): SyncClass => ({
  assignmentId: over.label,
  mode: "formative",
  live: true,
  hasHistory: false,
  studentsWithProgress: 0,
  objectiveIds: ["a", "b", "c"],
  ...over,
});
const ready = (id: string) => id !== "notready";

test("additions: allowed classes are ticked; graded classes with history are locked; closed classes left out", () => {
  const options = additionOptions(
    [
      cls({ label: "P1" }),
      cls({ label: "P3", studentsWithProgress: 12 }),
      cls({ label: "P6", mode: "graded", hasHistory: true }),
      cls({ label: "P7", mode: "graded" }),
      cls({ label: "Old", live: false }),
    ],
    ["d"],
    ready,
  );
  assert.deepEqual(
    options.map((o) => [o.label, o.checked, o.locked, o.note]),
    [
      ["P1", true, null, "No one has started yet."],
      ["P3", true, null, "Proficiency is recalculated: anyone at 100% now will be at 75%."],
      ["P6", false, "Locked: students have started this graded review. Duplicate the review for a retake.", null],
      ["P7", true, null, "No one has started yet."],
    ],
  );
});

test("additions: practice classes with history can still add", () => {
  const [o] = additionOptions([cls({ label: "P1", hasHistory: true, studentsWithProgress: 3 })], ["d"], ready);
  assert.equal(o.locked, null);
  assert.equal(o.checked, true);
});

test("additions: classes that already have all of them aren't offered; only the missing, ready ones are added", () => {
  const options = additionOptions(
    [cls({ label: "Has", objectiveIds: ["a", "d"] }), cls({ label: "P1" })],
    ["d"],
    ready,
  );
  assert.deepEqual(options.map((o) => [o.label, o.objectiveIds]), [["P1", ["d"]]]);
  const [mixed] = additionOptions([cls({ label: "P1" })], ["d", "notready"], ready);
  assert.deepEqual(mixed.objectiveIds, ["d"]);
  assert.equal(mixed.note, "No one has started yet.");
});

test("additions: an objective without 10 active questions is shown locked", () => {
  const [o] = additionOptions([cls({ label: "P1" })], ["notready"], ready);
  assert.equal(o.locked, "Needs 10 active questions first.");
  assert.equal(o.checked, false);
});

test("removals: start unticked; locked with history or when nothing would be left", () => {
  const options = removalOptions(
    [
      cls({ label: "P1" }),
      cls({ label: "P3", hasHistory: true }),
      cls({ label: "Only", objectiveIds: ["a"] }),
      cls({ label: "Without", objectiveIds: ["b", "c"] }),
      cls({ label: "Old", live: false }),
    ],
    ["a"],
  );
  assert.deepEqual(
    options.map((o) => [o.label, o.checked, o.locked]),
    [
      ["P1", false, null],
      ["P3", false, "Locked: students have started, so objectives can't be removed."],
      ["Only", false, "It would leave this class with no objectives."],
    ],
  );
});
