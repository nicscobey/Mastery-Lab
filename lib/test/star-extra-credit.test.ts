import assert from "node:assert/strict";
import test from "node:test";
import { gradesCsv } from "../grades";
import { extraCreditPayload, extraCreditText, validPoints, validTarget } from "../star-extra-credit";

test("extra credit settings: the database's names, and what counts as valid", () => {
  assert.deepEqual(extraCreditPayload({ unitId: "u", categoryId: "c", points: 2, starTarget: 100, showTarget: false }), {
    unit_id: "u",
    category_id: "c",
    points: 2,
    star_target: 100,
    show_target: false,
  });
  assert.deepEqual(extraCreditPayload({}), {});
  for (const ok of [0.5, 2, 1.25, 100]) assert.ok(validPoints(ok), String(ok));
  for (const bad of [0, -1, 100.5, 1.234, Number.NaN]) assert.ok(!validPoints(bad), String(bad));
  for (const ok of [1, 100, 10000]) assert.ok(validTarget(ok));
  for (const bad of [0, 2.5, 10001]) assert.ok(!validTarget(bad));
  assert.equal(extraCreditText(1.5, 2), "1.5 / 2");
  assert.equal(extraCreditText(0.333, 1), "0.33 / 1");
});

test("CSV: extra credit is its own column after the counts, never in the average", () => {
  const csv = gradesCsv({
    columns: [],
    rows: [{ name: "Ana", period: "P1", cells: [], extra: [1.5] }],
    averageLabel: "Unit average",
    extraColumns: [{ title: "Moles stars (Practice)" }],
  });
  assert.equal(csv, "Student,Period,Unit average,Missing,Late,Extra credit: Moles stars (Practice)\r\nAna,P1,,0,0,1.5\r\n");
  // Without extra credit, the export is as before.
  assert.equal(gradesCsv({ columns: [], rows: [{ name: "Ana", period: "P1", cells: [] }], averageLabel: "Unit average" }), "Student,Period,Unit average,Missing,Late\r\nAna,P1,,0,0\r\n");
});
