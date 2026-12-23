import assert from "node:assert/strict";
import { test } from "node:test";
import { historyLines, type HistoryRow } from "../grade-history";

const points = { as: "points", worth: 10 } as const;
const at = (logged_at: string, kind: HistoryRow["kind"], value: unknown): HistoryRow => ({ logged_at, kind, value });

test("each save is one line, newest first", () => {
  assert.deepEqual(
    historyLines([at("3", "excused", true), at("2", "mark", { mark: "late", percent: 10 }), at("1", "set", 80)], points),
    [
      { at: "3", text: "Excused" },
      { at: "2", text: "Marked Late, 10% off" },
      { at: "1", text: "Grade entered: 8 / 10" },
    ],
  );
});

test("clearing a curve or a fill to type a grade isn't news of its own", () => {
  assert.deepEqual(historyLines([at("1", "curve", null), at("1", "set", 90)], points), [{ at: "1", text: "Grade entered: 9 / 10" }]);
  assert.deepEqual(historyLines([at("1", "fill", null), at("1", "set", 90)], points), [{ at: "1", text: "Grade entered: 9 / 10" }]);
});

test("taking things away says so", () => {
  const said = (kind: HistoryRow["kind"]) => historyLines([at("1", kind, null)], points)[0].text;
  assert.equal(said("set"), "Typed grade taken away");
  assert.equal(said("excused"), "Not excused anymore");
  assert.equal(said("note"), "Note removed");
  assert.equal(said("mark"), "Status back to its own");
});
