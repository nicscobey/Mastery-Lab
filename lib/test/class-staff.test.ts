import assert from "node:assert/strict";
import { test } from "node:test";
import { toOverview, toSetup } from "@/lib/class-overview";
import { lastDayText, matchingTeachers, periodsPhrase } from "@/lib/class-staff";
import { firstToGrade, stepStudent, type RosterStudent } from "@/lib/grader";
import { historyLines } from "@/lib/grade-history";
import { scoreHistory, whoText } from "@/lib/grading-together";
import { notesByStudent, notesText, whoSeesShared } from "@/lib/student-notes";

test("someone's periods and last day, in words", () => {
  assert.equal(periodsPhrase(true, ["Period 1"]), "every period");
  assert.equal(periodsPhrase(false, ["Period 2"]), "Period 2");
  assert.equal(periodsPhrase(false, ["Period 10", "Period 2", "Period 4"]), "Period 2, Period 4 and Period 10");
  assert.equal(lastDayText("2027-03-12"), "Fri, Mar 12");
});

test("finding a teacher takes any part of the name, in any order", () => {
  const people = [{ name: "Tom Osei" }, { name: "Maya Lindqvist" }];
  assert.deepEqual(matchingTeachers(people, "ose t"), [people[0]]);
  assert.deepEqual(matchingTeachers(people, ""), people);
  assert.deepEqual(matchingTeachers(people, "rivera"), []);
});

const student = (studentId: string, more: Partial<RosterStudent> = {}): RosterStudent => ({ studentId, name: studentId, versionId: `v-${studentId}`, graded: false, excused: false, late: false, ...more });

test("Next student passes over anyone another teacher has open", () => {
  const roster = [student("a"), student("b"), student("c"), student("d", { versionId: null })];
  assert.equal(stepStudent(roster, "a", 1, { b: "Mr. Osei" })?.studentId, "c");
  assert.equal(stepStudent(roster, "c", -1, { b: "Mr. Osei" })?.studentId, "a");
  assert.equal(stepStudent(roster, "a", 1, { b: "Mr. Osei", c: "Ms. Lee" }), null, "nobody is free");
  assert.equal(stepStudent(roster, "a", 1, { a: "Mr. Osei" })?.studentId, "b", "the one open here still counts as the place");
  assert.equal(firstToGrade(roster, { a: "Mr. Osei" })?.studentId, "b");
  assert.equal(firstToGrade([student("a"), student("b", { graded: true })], { a: "Mr. Osei" })?.studentId, "a", "the only one left is still offered");
});

test("who gave a score shows only in a class more than one person teaches", () => {
  const together = { me: "1", names: { "1": "Ms. Rivera", "2": "Mr. Osei" } };
  assert.equal(whoText(together, "1"), "You");
  assert.equal(whoText(together, "2"), "Mr. Osei");
  assert.equal(whoText(together, "gone"), null);
  assert.equal(whoText(null, "2"), null);
});

test("a hand-in score's history, newest first", () => {
  const line = (id: string | null, name: string | null, total: number | null) => ({ id, name, total, at: "2027-01-14T18:05:00Z" });
  assert.deepEqual(
    scoreHistory([line("2", "Mr. Osei", 16), line("1", "Ms. Rivera", 17.5), line(null, null, null), line("1", "Ms. Rivera", 3)], 20, "1").map((l) => `${l.who} ${l.did}`),
    ["You gave 3 of 20", "A teacher took the score away", "You changed 16 to 17.5", "Mr. Osei gave 16 of 20"],
  );
});

test("a typed grade's history says who typed it", () => {
  const rows = [
    { kind: "set" as const, value: 90, logged_at: "2", teacher_id: "b" },
    { kind: "fill" as const, value: 80, logged_at: "1", teacher_id: "a" },
  ];
  assert.deepEqual(historyLines(rows, { as: "percent", worth: 0 }).map((l) => l.by), ["b", "a"]);
});

test("who a shared note reaches", () => {
  const who = (name: string, more = {}) => ({ name, you: false, ended: false, allPeriods: true, periodIds: [], ...more });
  const all = [who("Ms. Rivera", { you: true }), who("Mr. Osei"), who("Ms. Lee", { allPeriods: false, periodIds: ["p2"] }), who("Mx. Old", { ended: true })];
  assert.equal(whoSeesShared(all, ["p2"]), "Mr. Osei and Ms. Lee will see it.");
  assert.equal(whoSeesShared(all, ["p4"]), "Mr. Osei will see it.");
  assert.equal(whoSeesShared([all[0]], ["p2"]), "Teachers added to this class later will see it.");
  assert.equal(notesText(1), "1 note");
  assert.deepEqual(Object.keys(notesByStudent([{ id: "n", student_id: "s", body: "x", shared: false, created_at: "", mine: true, author: "A" }])), ["s"]);
});

test("the teachers students see", () => {
  const others = [
    { name: "Mr. Osei", role: "co_teacher", email: "osei@school.example", room: "210", office_hours: "", booking_url: null, note_html: "", periods: null },
    { name: "Ms. Lee", role: "helper", periods: ["Period 2"] },
  ];
  const seen = toOverview({ name: "Chemistry", contact: { name: "Ms. Rivera" }, teachers: others })!;
  assert.deepEqual(seen.others.map((o) => [o.name, o.helper, o.email, o.periods]), [["Mr. Osei", false, "osei@school.example", null], ["Ms. Lee", true, null, ["Period 2"]]]);
  assert.deepEqual(toOverview({ name: "Chemistry", contact: {} })!.others, []);
  assert.equal(toSetup({ contact: {}, main: true }).main, null);
  assert.equal(toSetup({ contact: {}, main: false, main_contact: { name: "Ms. Rivera" }, others }).main?.name, "Ms. Rivera");
});
