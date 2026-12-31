import assert from "node:assert/strict";
import { test } from "node:test";
import { classGrade, gradeText, hasOwnScore, itemGrade, itemWords, newestFirst, onePerActivity, type ClassGradeItem } from "@/lib/class-grade";
import { gradesCsv, type GradeCell } from "@/lib/grades";
import { paperScoreOf, toItem, type RawItem } from "@/lib/student-class-grade";

const cats = [
  { id: "p", name: "Practice", weight: 40 },
  { id: "t", name: "Tests", weight: 60 },
];
const w = { weighted: true, categories: cats };
const u = { weighted: false, categories: cats };
const it = (categoryId: string | null, grade: number | null, points = 10) => ({ categoryId, grade, points });

test("weighted: each category's average by its weight, however many items it has", () => {
  const g = classGrade(w, [it("p", 100), it("p", 80), it("t", 70)]);
  assert.equal(g.overall, 90 * 0.4 + 70 * 0.6);
  assert.equal(g.counted, 3);
  assert.deepEqual(g.categories.map((c) => [c.average, c.counted]), [[90, 2], [70, 1]]);
});

test("a category with nothing graded yet is left out, not a zero; a real zero counts", () => {
  assert.equal(classGrade(w, [it("p", 90), it("t", null)]).overall, 90);
  assert.equal(classGrade(w, [it("p", 90)]).categories[1].average, null);
  assert.equal(classGrade(w, [it("p", 90), it("t", 0)]).overall, 36);
});

test("weights that don't add up to 100 still share the grade; all zero gives none", () => {
  const odd = { weighted: true, categories: [{ ...cats[0], weight: 10 }, { ...cats[1], weight: 30 }] };
  assert.equal(classGrade(odd, [it("p", 100), it("t", 60)]).overall, 70);
  const zero = { weighted: true, categories: cats.map((c) => ({ ...c, weight: 0 })) };
  assert.equal(classGrade(zero, [it("p", 100)]).overall, null);
});

test("bigger items count more: a 5/10 quiz and a 90/100 test are 95 of 110 points", () => {
  const g = classGrade(w, [it("t", 50, 10), it("t", 90, 100)]);
  assert.equal(g.overall?.toFixed(4), "86.3636");
  assert.deepEqual([g.categories[1].earned, g.categories[1].possible, g.categories[1].counted], [95, 110, 2]);
  // Weighted: a category's size doesn't change its share.
  assert.equal(classGrade(w, [it("p", 100, 1), it("t", 50, 500)]).overall, 70);
  // An item worth nothing can't be divided by.
  assert.equal(classGrade(w, [it("t", 50, 0)]).overall, null);
});

test("not weighted, or no categories: all the points together", () => {
  assert.equal(classGrade(u, [it("p", 100, 30), it("t", 60, 10)]).overall, 90);
  assert.equal(classGrade({ weighted: false, categories: [] }, [it(null, 100, 30), it(null, 60, 10)]).overall, 90);
  assert.equal(classGrade(u, [it("p", 100), it("p", 80), it("t", 60)]).overall, 80);
  assert.equal(classGrade({ weighted: true, categories: [] }, [it(null, 100), it(null, 50), it(null, null)]).overall, 75);
});

test("with categories, an item in none doesn't count, weighted or not", () => {
  for (const s of [w, u]) {
    const g = classGrade(s, [it("p", 90), it(null, 0), it("gone", 0)]);
    assert.deepEqual([g.overall, g.counted], [90, 1]);
  }
});

test("nothing counts yet: no grade, never 0", () => {
  assert.deepEqual([classGrade(w, []).overall, classGrade(w, [it("p", null)]).overall], [null, null]);
  assert.equal(classGrade({ weighted: false, categories: [] }, []).overall, null);
});

test("extra credit adds points earned, not points possible, over 100 too, only once its category has a grade", () => {
  const extra = [{ categoryId: "p", points: 2 }];
  // 9 of 10, plus 2: 110%.
  assert.equal(classGrade(w, [it("p", 90), it("t", 70)], extra).overall?.toFixed(6), "86.000000");
  assert.equal(classGrade(w, [it("p", 90, 100)], extra).overall, 92);
  assert.equal(classGrade(w, [it("t", 70)], extra).overall, 70);
  assert.equal(classGrade(u, [it("p", 80), it("t", 80), it("t", 80), it("t", 80)], extra).overall, 85);
  assert.equal(classGrade(u, [it("t", 80)], extra).overall, 80);
});

test("the number: one decimal, dropped when it's zero", () => {
  assert.deepEqual([gradeText(89.6), gradeText(89.96), gradeText(90), gradeText(66.6667), gradeText(0)], ["89.6%", "90%", "90%", "66.7%", "0%"]);
});

const base: ClassGradeItem = {
  kind: "practice", itemId: "i", activityId: "a", periodId: "p1", categoryId: "p", title: "Moles", testKind: null, labId: null, graded: true, points: 10,
  opensAt: "2026-12-01T08:00:00Z", dueAt: "2026-12-05T08:00:00Z", status: "graded", gradePct: 92, scorePct: 92, earned: null, possible: null,
  lateDeduction: 0, released: true, term: null, part: null,
};
const words = (over: Partial<ClassGradeItem>, inCategory = true) => {
  const { main, note } = itemWords({ ...base, ...over }, inCategory);
  return [main, note];
};

test("an item's status in words", () => {
  assert.deepEqual(words({}), ["92%", null]);
  assert.deepEqual(words({ status: "missing", gradePct: 0 }), ["Missing", "Counts as 0%"]);
  assert.deepEqual(words({ status: "missing", gradePct: 50 }), ["Missing", "Counts as 50%"]);
  assert.deepEqual(words({ gradePct: 77, lateDeduction: 10 }), ["77%", "Late: 10% off"]);
  // No late policy: 0 until the teacher decides, and it says so.
  assert.deepEqual(words({ kind: "lab", status: "late", gradePct: 0, scorePct: 97.5 }), ["0%", "You got 97.5%. Late work counts as 0 here until your teacher decides."]);
  assert.deepEqual(words({ status: "late", gradePct: 0, scorePct: null }), ["0%", "Late work counts as 0 here until your teacher decides."]);
  assert.deepEqual(words({ status: "late", gradePct: 0, policyOn: true }), ["0%", "Late"]);
  assert.deepEqual(words({ status: "excused", gradePct: null }), ["Excused", "Doesn’t count for or against you"]);
  assert.deepEqual(words({ kind: "test", status: "score_hidden", gradePct: null, scorePct: null }), ["Handed in", "Your teacher hasn’t shared this score yet"]);
  assert.deepEqual(words({ kind: "handin", status: "score_pending", gradePct: null, scorePct: null }), ["Handed in", "Not graded yet"]);
  assert.deepEqual(words({ status: "not_started", gradePct: null, scorePct: null }), ["Not started", "Not due yet"]);
  assert.deepEqual(words({ status: "in_progress", gradePct: null, scorePct: 50 }), ["50% so far", "Counts after it’s due"]);
  assert.deepEqual(words({}, false), ["92%", "Doesn’t count toward your class grade"]);
  assert.equal(itemGrade({ graded: true, status: "score_hidden", gradePct: 100, scorePct: 100 }), null);
});

test("a score counts as soon as it's in; practice under way waits for its due date", () => {
  const now = (status: ClassGradeItem["status"], scorePct: number | null, graded = true) => itemGrade({ graded, status, gradePct: null, scorePct });
  assert.deepEqual([now("submitted", 75), now("handed_in", 88), now("complete", null), now("proficient", 100)], [75, 88, 100, 100]);
  assert.deepEqual([now("in_progress", 50), now("not_started", null), now("score_pending", null), now("excused", null)], [null, null, null, null]);
  assert.deepEqual([now("submitted", 75, false), now("proficient", 100, false)], [null, null], "not graded never counts");
  assert.deepEqual(words({ kind: "test", status: "submitted", gradePct: null, scorePct: 75 }), ["75%", null]);
});

test("one row per item: the period they're in now; newest first by due date", () => {
  const old = { ...base, itemId: "old", periodId: "p0", opensAt: "2026-12-02T08:00:00Z" };
  assert.deepEqual(onePerActivity([old, base], "p1").map((i) => i.itemId), ["i"]);
  assert.deepEqual(onePerActivity([old, base], "p2").map((i) => i.itemId), ["old"]);
  const undated = { ...base, itemId: "u", dueAt: null, opensAt: "2026-12-10T08:00:00Z" };
  const later = { ...base, itemId: "l", dueAt: "2026-12-06T07:00:00+00:00" };
  assert.deepEqual(newestFirst([base, later, undated]).map((i) => i.itemId), ["u", "l", "i"]);
});

test("CSV: the class grade is a column after Period; All units leaves the plain average out", () => {
  const rows = [{ name: "Ana", period: "P1", cells: [], classGrade: 89.567 }, { name: "Ben", period: "P1", cells: [], classGrade: null }];
  assert.equal(
    gradesCsv({ columns: [], rows, averageLabel: null, withClassGrade: true }),
    "Student,Period,Class grade,Missing,Late\r\nAna,P1,89.57,0,0\r\nBen,P1,,0,0\r\n",
  );
});

test("a score typed for a paper says who entered it; one from Fill in empty scores says it was filled in", () => {
  const raw = (more: Partial<RawItem>): RawItem => ({
    kind: "handin", item_id: "i", activity_id: "a", class_id: "p", category_id: null, title: "Lab report", test_kind: null, lab_id: null, graded: true, points: 20,
    opens_at: "2026-11-01T00:00:00Z", due_at: "2026-11-02T00:00:00Z", status: "score_pending", released: true, term: null, part: null, ...more,
  });
  const typed = toItem(raw({ filled: 80, filled_by_hand: true, note: "<p>Neat.</p>" }));
  assert.equal(itemWords(typed).note, "Entered by your teacher");
  assert.deepEqual(paperScoreOf(typed), { main: "80%", why: "Entered by your teacher", points: "16 out of 20 points", noteHtml: "<p>Neat.</p>" });
  const filled = toItem(raw({ filled: 80, filled_by_hand: false }));
  assert.equal(itemWords(filled).note, "Filled in by your teacher");
  assert.equal(paperScoreOf(filled), null);
  assert.equal(paperScoreOf(toItem(raw({ status: "handed_in", grade_pct: 90, filled: 80, filled_by_hand: true }))), null, "their file has the score");
  // Hidden from students: only one that could be shared counts.
  const cell = (more: object) => ({ kind: "handin", status: "score_pending", toGrade: false, gradePct: null, change: typed.change, ...more }) as unknown as GradeCell;
  assert.deepEqual([hasOwnScore(cell({})), hasOwnScore(cell({ change: filled.change })), hasOwnScore(cell({ kind: "test" }))], [true, false, false]);
});
