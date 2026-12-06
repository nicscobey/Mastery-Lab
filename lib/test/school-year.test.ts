// School years in forms and labels (mirrors private.normalize_school_year and
// private.school_year_for; the database tests cover those).
import test from "node:test";
import assert from "node:assert/strict";
import { formatSchoolYear, isSubject, normalizeSchoolYear, schoolYearFor, subjectLabel } from "../school-year";

test("every accepted spelling becomes 2026-27; anything else is null", () => {
  const cases: [string | null, string | null][] = [
    ["2026-27", "2026-27"], ["26-27", "2026-27"], ["2026-2027", "2026-27"], ["2026/27", "2026-27"],
    ["26/27", "2026-27"], ["2026–27", "2026-27"], ["2026—27", "2026-27"], [" 2026 - 27 ", "2026-27"],
    ["2099-00", "2099-00"], ["99-00", "2099-00"],
    ["2026-28", null], ["2026", null], ["abc", null], ["", null], [null, null], ["1999-00", null], ["2026-027", null],
  ];
  for (const [input, expected] of cases) assert.equal(normalizeSchoolYear(input), expected, String(input));
});

test("a school year starts July 1", () => {
  assert.equal(schoolYearFor(new Date(2026, 5, 30)), "2025-26");
  assert.equal(schoolYearFor(new Date(2026, 6, 1)), "2026-27");
  assert.equal(schoolYearFor(new Date(2027, 0, 15)), "2026-27");
  assert.equal(schoolYearFor(new Date(2099, 7, 1)), "2099-00");
});

test("labels: an en dash for the year; subject names from the list", () => {
  assert.equal(formatSchoolYear("2026-27"), "2026–27");
  assert.equal(formatSchoolYear(null), "");
  assert.equal(subjectLabel("earth-science"), "Earth & environmental science");
  assert.equal(subjectLabel("computer-science"), "Computer science");
  assert.equal(subjectLabel("alchemy"), "Other");
  assert.ok(isSubject("math"));
  assert.ok(!isSubject("alchemy"));
});
