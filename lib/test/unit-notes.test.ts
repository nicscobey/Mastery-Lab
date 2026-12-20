import assert from "node:assert/strict";
import test from "node:test";
import { checkNoteDates, headingDates } from "@/lib/unit-notes";

// U2: a heading's dates, as the Units list and the student's page show them.
test("heading dates in words: a range, one day, only a start, only an end, none", () => {
  assert.equal(headingDates("2027-01-04", "2027-01-08"), "Mon Jan 4 – Fri Jan 8");
  assert.equal(headingDates("2027-01-04", "2027-01-04"), "Mon Jan 4");
  assert.equal(headingDates("2027-01-04", null), "From Mon Jan 4");
  assert.equal(headingDates(null, "2027-01-08"), "Until Fri Jan 8");
  assert.equal(headingDates(null, null), "");
});

test("an end date before the start says what to do; the same day or no dates are fine", () => {
  assert.match(checkNoteDates("2027-01-08", "2027-01-04") ?? "", /end date is before the start date/);
  assert.equal(checkNoteDates("2027-01-04", "2027-01-04"), null);
  assert.equal(checkNoteDates(null, "2027-01-04"), null);
  assert.equal(checkNoteDates(null, null), null);
});
