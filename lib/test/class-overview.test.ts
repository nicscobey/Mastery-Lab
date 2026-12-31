import assert from "node:assert/strict";
import test from "node:test";
import { behindThenNext, looksLikeEmail, openUnitLabel, periodNames, toFamilyOverview, toOverview, toSetup, unitDays, whose } from "@/lib/class-overview";
import type { WorkLike } from "@/lib/student-unit-page";

const work = (title: string, state: WorkLike["state"], dueAt: string | null, position = 1): WorkLike => ({
  id: title,
  kind: "practice",
  title,
  dueAt,
  state,
  answered: false,
  unitId: null,
  position,
});

test("what's behind comes first, the most recent first; then what's due next; done work isn't listed", () => {
  const list = [
    work("no date", "open", null, 2),
    work("next week", "open", "2026-11-23T08:00:00Z"),
    work("done", "done", "2026-11-17T08:00:00Z"),
    work("old miss", "past_due", "2026-10-01T08:00:00Z"),
    work("tomorrow", "open", "2026-11-18T08:00:00Z"),
    work("last week", "past_due", "2026-11-10T08:00:00Z"),
  ];
  const titles = (o?: Parameters<typeof behindThenNext>[1]) => behindThenNext(list, o).map((a) => a.title);
  assert.deepEqual(titles(), ["last week", "old miss", "tomorrow", "next week", "no date"]);
  assert.deepEqual(titles({ behind: 1, next: 1 }), ["last week", "tomorrow"]);
  assert.deepEqual(behindThenNext([]), []);
});

test("period names read as a sentence, in period order", () => {
  assert.equal(periodNames(["Period 5", "Period 2"]), "Periods 2 and 5");
  assert.equal(periodNames(["Period 10", "Period 2", "Period 3"]), "Periods 2, 3 and 10");
  assert.equal(periodNames(["Period 3"]), "Period 3");
  assert.equal(periodNames(["Morning", "Period 3"]), "Morning and Period 3");
});

test("the unit's button and dates", () => {
  assert.equal(openUnitLabel("Unit 4: Moles"), "Open Unit 4");
  assert.equal(openUnitLabel("Unit 4"), "Open Unit 4");
  assert.equal(openUnitLabel("Unit 4B - Moles"), "Open Unit 4B");
  assert.equal(openUnitLabel("The mole"), "Open this unit");
  assert.equal(openUnitLabel("Unit circle and radians"), "Open this unit");
  assert.equal(unitDays({ startsOn: "2026-11-09", endsOn: "2026-12-04" }), "Nov 9 to Dec 4");
  assert.equal(unitDays({ startsOn: "2026-11-09", endsOn: "2026-11-09" }), "Nov 9");
  assert.equal(unitDays({ startsOn: null, endsOn: null }), "");
  assert.equal(whose("Kim Park"), "Kim’s");
});

test("an email address, or something that can't be one", () => {
  for (const ok of ["a@school.example", "first.last@mail.school.example"]) assert.ok(looksLikeEmail(ok), ok);
  for (const no of ["", "me", "me@school", "me @school.org", "a@b@c.org", '"x"@school.org']) assert.ok(!looksLikeEmail(no), no);
});

test("the database's answers: nothing is nothing, labs take their own names, and a parent's work says what kind it is", () => {
  assert.equal(toOverview(null), null);
  assert.equal(toFamilyOverview(null), null);
  const raw = {
    name: "Chemistry",
    period: "Period 2",
    student: "Kim Park",
    contact: { name: "Ms. Rivera", email: null, room: "", office_hours: "", booking_url: null, note_html: "" },
    syllabus: true,
    pinned: [],
    unit: null,
    dates: [{ kind: "lab", id: "l", title: null, lab_id: "titration", at: "2026-11-18T08:00:00Z", ends_at: null, minutes: null, on: null, note: null, excused: false }],
    study: [],
    objectives: [],
    work: [{ kind: "quiz", id: "q", title: "Quiz", lab_id: null, unit_id: null, due_at: null, state: "open", started: false, excused: false, upcoming: true }],
  };
  const v = toFamilyOverview(raw)!;
  assert.match(v.dates[0].title, /titration/i);
  assert.deepEqual([v.work[0].kind, v.work[0].test, v.work[0].upcoming], ["test", "quiz", true]);
  assert.deepEqual([v.contact.email, v.hasSyllabus, v.unit], [null, true, null]);
});

test("the teacher's dates are soonest first, by their first period", () => {
  const date = (title: string, days: { at?: string; on?: string }[]) => ({ kind: "added", id: title, title, days: days.map((d) => ({ class_id: "p", ...d })) });
  const v = toSetup({ dates: [date("late", [{ on: "2026-11-20" }]), date("early", [{ on: "2026-12-01" }, { on: "2026-11-18" }]), date("work", [{ at: "2026-11-19T17:00:00Z" }])] });
  assert.deepEqual(v.dates.map((d) => d.title), ["early", "work", "late"]);
  assert.equal(v.everywhere, null);
});

test("the teacher's dates say how each is submitted, by the class item; one the teacher added has nothing to submit", () => {
  const days = [{ class_id: "p", at: "2026-11-19T17:00:00Z" }];
  const v = toSetup(
    { dates: [{ kind: "quiz", id: "q", activity_id: "act-q", title: "Quiz", days }, { kind: "lab", id: "act-l", lab_id: "titration", days }, { kind: "added", id: "a", title: "Trip", days }] },
    new Map([["act-q", "paper"], ["act-l", "class"]]),
  );
  assert.deepEqual(Object.fromEntries(v.dates.map((d) => [d.id, d.submitBy])), { q: "paper", "act-l": "class", a: null });
});
