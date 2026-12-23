import assert from "node:assert/strict";
import test from "node:test";
import { classGrade } from "../class-grade";
import { DEFAULT_LETTERS } from "../letters";
import { closingOf, fromSaved, leftText, sameGrade, savedText, toClosing, toSaved, toState } from "../semester-close";

const setup = { weighted: true, categories: [{ id: "t", name: "Tests", weight: 60 }, { id: "q", name: "Quizzes", weight: 40, drop: 1 }], letters: DEFAULT_LETTERS };
const grade = classGrade(setup, [
  { id: "t1", categoryId: "t", points: 200, grade: 88 },
  { id: "q1", categoryId: "q", points: 10, grade: 40 },
  { id: "q2", categoryId: "q", points: 100, grade: 60 },
  { id: "q3", categoryId: "q", points: 50, grade: 90 },
]);

test("a saved grade comes back exactly as it was, categories and what was dropped included", () => {
  const saved = toSaved("ana", grade, ["x"]);
  assert.deepEqual([saved.student_id, saved.hidden], ["ana", ["x"]]);
  const back = fromSaved(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(back, grade);
  assert.deepEqual([savedText(back), back.dropped], ["85.5% B", ["q2"]]);
});

test("the same on screen is the same grade, whatever the later decimals", () => {
  assert.equal(sameGrade({ overall: 85.4667, letter: "B" }, { overall: 85.4999, letter: "B" }), true);
  assert.equal(sameGrade({ overall: 85.5, letter: "B" }, { overall: 85.4, letter: "B" }), false);
  assert.equal(sameGrade({ overall: 85.5, letter: "B" }, { overall: 85.5, letter: null }), false);
  assert.equal(savedText({ overall: null, letter: null }), "No grade");
});

test("what's left, in words", () => {
  assert.equal(leftText(14, 22), "14 things aren’t graded yet and 22 scores aren’t shared");
  assert.equal(leftText(1, 0), "1 thing isn’t graded yet");
  assert.equal(leftText(0, 1), "1 score isn’t shared");
  assert.equal(leftText(0, 0), null);
  assert.equal(leftText(null, null), null);
});

test("what the database sends; no semesters is null", () => {
  assert.equal(toState(null), null);
  const s = toState({
    terms: [{ term: 1, ended: true, ready_at: null, closed_at: "2027-01-10T00:00:00Z" }, { term: 2, ended: false, ready_at: null, closed_at: null }],
    grades: [{ term: 1, student_id: "a", name: "Ana", percent: "85.5", letter: "B", detail: { counted: 4 }, here: false }],
    requests: [{ term: 1, student_id: "a", percent: 88, letter: "B+", approved: null }],
  })!;
  assert.deepEqual([s.terms[0].closedAt !== null, s.terms[1].toGrade, s.grades[0].overall, s.grades[0].here, s.requests[0].approved], [true, null, 85.5, false, null]);
  const a = toClosing({ classes: [{ course_id: "c", name: "Chem", teacher: null, term: 1, ready_at: null, closed_at: null, to_grade: 3, unshared: 0 }], requests: [] });
  assert.deepEqual([a.classes[0].toGrade, a.classes[0].teacher], [3, "Teacher"]);
});

test("a closed class's page: whose grade would change, what was asked, and who left", () => {
  const g = (studentId: string, percent: number | null, letter: string | null, here = true) => ({
    ...fromSaved({ percent, letter, detail: {} }), term: 1 as const, studentId, name: studentId, here,
  });
  const now = (student_id: string, percent: number | null, letter: string | null) => ({ name: student_id, grade: { student_id, percent, letter, detail: { counted: 1, dropped: [], categories: [] }, hidden: [] } });
  const state = {
    terms: [{ term: 1 as const, ended: true, readyAt: "x", closedAt: "y", toGrade: null, unshared: null }],
    grades: [g("same", 80.01, "B−"), g("up", 85.5, "B"), g("asked", 70, "C−"), g("no", 60, "D−"), g("gone", 75, "C", false), g("empty", null, null, false)],
    requests: [
      { term: 1 as const, studentId: "asked", overall: 75, letter: "C", approved: null },
      { term: 1 as const, studentId: "no", overall: 65, letter: "D", approved: false },
      { term: 1 as const, studentId: "up", overall: 86, letter: "B", approved: null },
    ],
  };
  const c = closingOf(state, 1, [now("same", 80.02, "B−"), now("up", 88, "B+"), now("asked", 75, "C"), now("no", 65, "D"), now("new", 90, "A−")])!;
  assert.deepEqual(c.changed.map((x) => [x.studentId, x.asked, savedText(x.saved), savedText(x.now)]), [
    ["up", null, "85.5% B", "88% B+"], ["asked", "waiting", "70% C−", "75% C"], ["no", "declined", "60% D−", "65% D"], ["new", null, "No grade", "90% A−"],
  ]);
  assert.deepEqual(c.left.map((x) => x.studentId), ["gone"]);
  assert.equal(closingOf({ ...state, terms: [{ ...state.terms[0], ended: false, closedAt: null, readyAt: null }] }, 1, []), null);
  assert.equal(closingOf(null, 1, []), null);
});
