import assert from "node:assert/strict";
import test from "node:test";
import { datesProblem, dayText, guessDates, hasStarted, toTerms, type TermEvent } from "../semesters";

/** Weekdays, less a winter break. */
const days: string[] = [];
for (let d = new Date("2026-08-17T12:00:00Z"); d <= new Date("2027-06-04T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
  const day = d.toISOString().slice(0, 10);
  if (d.getUTCDay() % 6 !== 0 && !(day >= "2026-12-21" && day <= "2027-01-04")) days.push(day);
}
const on = (title: string, from: string, to = from): TermEvent => ({ title, from, to });

test("the calendar's own words for the end of Semester 1", () => {
  for (const title of [
    "Semester 1 ends", "End of First Semester", "Last day of 1st semester", "1st Semester Ends", "End of Sem 1", "First Semester ends - Minimum Day",
    "END OF SEMESTER I", "Fall Semester ends", "End of Quarter 2 / End of Semester 1", "Last Day of Semester One",
  ]) {
    const g = guessDates([on(title, "2026-12-18")], days);
    assert.deepEqual([g?.s1EndsOn, g?.found, title], ["2026-12-18", ["s1EndsOn"], title]);
    // The next school day, after the break.
    assert.equal(g?.s2StartsOn, "2027-01-05");
    assert.deepEqual([g?.startsOn, g?.endsOn], ["2026-08-17", "2027-06-04"]);
  }
});

test("only the start of Semester 2 named: Semester 1 ends the school day before", () => {
  for (const title of ["Semester 2 begins", "First Day of Second Semester", "Start of Spring Semester", "2nd Semester Starts"]) {
    const g = guessDates([on(title, "2027-01-05")], days);
    assert.deepEqual([g?.s1EndsOn, g?.s2StartsOn, g?.found], ["2026-12-18", "2027-01-05", ["s2StartsOn"]], title);
  }
});

test("both in one event, an event of several days, and all four", () => {
  assert.deepEqual(guessDates([on("Semester 1 ends", "2026-12-16", "2026-12-18")], days)?.s1EndsOn, "2026-12-18");
  const g = guessDates([on("Semester 2 ends", "2027-06-03"), on("Semester 1 begins", "2026-08-18"), on("Semester 2 begins", "2027-01-05"), on("Semester 1 ends", "2026-12-17")], days);
  assert.deepEqual(g, { startsOn: "2026-08-18", s1EndsOn: "2026-12-17", s2StartsOn: "2027-01-05", endsOn: "2027-06-03", found: ["endsOn", "s1EndsOn", "s2StartsOn", "startsOn"] });
});

test("words that don't say which day are left alone: an even split, marked as found nowhere", () => {
  for (const title of ["Semester 1 Finals", "Semester break", "Quarter 1 ends", "Semester 1 grades due", "Ends"]) {
    const g = guessDates([on(title, "2026-12-15")], days);
    assert.deepEqual(g?.found, [], title);
    const first = days.filter((d) => d <= g!.s1EndsOn).length;
    assert.ok(Math.abs(first - (days.length - first)) <= 1);
    assert.equal(g!.s2StartsOn, days[first]);
  }
});

test("dates that can't be right fall back to the split; nothing to go on gives no guess", () => {
  assert.deepEqual(guessDates([on("Semester 1 ends", "2027-03-01"), on("Semester 2 begins", "2027-01-05")], days)?.found, []);
  assert.equal(guessDates([], []), null);
  assert.equal(guessDates([on("Semester 1 ends", "2026-12-18")], []), null);
});

test("typed dates: the first problem, in words", () => {
  const ok = { startsOn: "2026-08-17", s1EndsOn: "2026-12-18", s2StartsOn: "2027-01-05", endsOn: "2027-06-04" };
  assert.equal(datesProblem(ok), null);
  assert.equal(datesProblem({ ...ok, endsOn: "" }), "Fill in all four dates.");
  assert.equal(datesProblem({ ...ok, s1EndsOn: "2026-08-01" }), "Semester 1 ends before it starts.");
  assert.equal(datesProblem({ ...ok, s2StartsOn: "2026-12-18" }), "Semester 2 has to start after Semester 1 ends.");
  assert.equal(datesProblem({ ...ok, endsOn: "2027-01-04" }), "Semester 2 ends before it starts.");
  assert.equal(dayText("2026-12-18"), "Dec 18, 2026");
});

test("what the database sends", () => {
  const raw = { starts_on: "2026-08-17", s1_ends_on: "2026-12-18", s2_starts_on: "2027-01-05", ends_on: "2027-06-04", today: "2026-12-22", current: 1 };
  const terms = toTerms(raw)!;
  assert.deepEqual([terms.current, hasStarted(terms, 1), hasStarted(terms, 2)], [1, true, false]);
  assert.equal(toTerms(null), null);
});
