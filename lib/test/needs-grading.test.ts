import assert from "node:assert/strict";
import test from "node:test";
import { toGradeItems, waitingBy, waitingIn, type ToGradeRow } from "../needs-grading";
import { gradeItemPath, typeScoresPath } from "../paths";

const row = (over: Partial<ToGradeRow>): ToGradeRow => ({
  courseId: "c1", courseName: "Chemistry", periodId: "p1", period: "Period 1", handInId: "h1", assessmentId: null, labId: null, activityId: "a1",
  title: "Worksheet", waiting: 1, late: 0, again: 0, oldestAt: "2027-01-10T10:00:00Z", handedInAt: ["2027-01-10T10:00:00Z"], ...over,
});

test("one entry per hand-in, the longest waiting first; periods in number order", () => {
  const rows = [
    row({ handInId: "h2", activityId: "a2", title: "Poster", waiting: 4, oldestAt: "2027-01-09T10:00:00Z" }),
    row({ periodId: "p10", period: "Period 10", waiting: 3, late: 1, oldestAt: "2027-01-10T10:00:00Z" }),
    row({ periodId: "p2", period: "Period 2", waiting: 2, late: 1, again: 1, oldestAt: "2027-01-08T10:00:00+00:00" }),
  ];
  const [first, second] = toGradeItems(rows);
  assert.deepEqual([first.title, first.late, first.again, first.oldestAt], ["Worksheet", 2, 1, "2027-01-08T10:00:00+00:00"]);
  assert.deepEqual(first.periods.map((p) => [p.label, p.waiting]), [["Period 2", 2], ["Period 10", 3]]);
  assert.equal(second.title, "Poster");
  assert.deepEqual([first.waiting, second.waiting], [5, 4]);
});

test("an assessment with answers to grade is its own entry", () => {
  const [a, b] = toGradeItems([row({}), row({ handInId: null, assessmentId: "t1", activityId: "a9", title: "Unit 1 quiz", oldestAt: "2027-01-11T10:00:00Z" })]);
  assert.deepEqual([a.handInId, a.assessmentId, b.handInId, b.assessmentId], ["h1", null, null, "t1"]);
});

test("papers and files of one hand-in: one entry, one line for the period, and how many are papers", () => {
  const [i, ...more] = toGradeItems([row({ waiting: 2 }), row({ waiting: 5, papers: true, oldestAt: "2027-01-09T10:00:00Z" }), row({ periodId: "p2", period: "Period 2", waiting: 3, papers: true })]);
  assert.equal(more.length, 0);
  assert.deepEqual([i.waiting, i.papers, i.oldestAt], [10, 8, "2027-01-09T10:00:00Z"]);
  assert.deepEqual(i.periods.map((p) => [p.label, p.waiting, p.papers]), [["Period 1", 7, 5], ["Period 2", 3, 3]]);
  // Files are graded where there are some; papers have their scores typed in Grades.
  assert.match(gradeItemPath(i), /p1/);
  assert.match(typeScoresPath(i), /\/grades\?.*to_grade/);
  assert.doesNotMatch(typeScoresPath(i), /period=/);
  assert.match(typeScoresPath(toGradeItems([row({ papers: true })])[0]), /period=p1/);
});

test("the newest hand-in of any period comes first", () => {
  const [item] = toGradeItems([row({ handedInAt: ["2027-01-10T10:00:00Z"] }), row({ periodId: "p2", handedInAt: ["2027-01-12T10:00:00Z", "2027-01-09T10:00:00Z"] })]);
  assert.deepEqual(item.handedInAt, ["2027-01-12T10:00:00Z", "2027-01-10T10:00:00Z", "2027-01-09T10:00:00Z"]);
});

test("counts: in all, by class and by item; none is empty", () => {
  const rows = [row({ waiting: 2 }), row({ periodId: "p2", waiting: 3 }), row({ courseId: "c2", handInId: "h2", activityId: "a2", waiting: 4 })];
  assert.equal(waitingIn(rows), 9);
  assert.deepEqual(waitingBy(rows, "courseId"), { c1: 5, c2: 4 });
  assert.deepEqual(waitingBy(rows, "activityId"), { a1: 5, a2: 4 });
  assert.deepEqual([toGradeItems([]), waitingIn([]), waitingBy([], "courseId")], [[], 0, {}]);
});
