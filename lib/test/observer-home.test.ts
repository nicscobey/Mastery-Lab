import assert from "node:assert/strict";
import { test } from "node:test";
import type { FamilyClass } from "@/lib/family-view";
import { DEFAULT_LETTERS } from "@/lib/letters";
import { gradeDrops, initials, missingWork, newScores, progressWord, settledWork, studentLine, within, type ObservedWork } from "@/lib/observer-home";
import { signInProviders } from "@/lib/sign-in-with";
import { toStudentClassGrade, type RawClassGrade, type RawItem } from "@/lib/student-class-grade";

const NOW = Date.parse("2026-11-16T12:00:00Z");
const DAY = 86400000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const item = ({ id, ...r }: Partial<RawItem> & { id: string }): RawItem => ({
  kind: "test", item_id: id, activity_id: `a-${id}`, class_id: "p1", category_id: "tests", title: id, test_kind: "test", lab_id: null, graded: true, points: 100,
  opens_at: ago(30), due_at: ago(10), status: "graded", grade_pct: null, score_pct: null, released: true, term: null, part: null, ...r,
});
const times = (counted: number | null, canHandIn = false) => ({ handed_at: null, counted_at: counted === null ? null : ago(counted), changed_at: null, can_hand_in: canHandIn, most: null, skills: null, skills_done: null });
const grade = (over: Partial<RawClassGrade> = {}) =>
  toStudentClassGrade(
    {
      current_year: true, terms: null, weighted: false, letters: { scale: DEFAULT_LETTERS.scale, round_up: true },
      categories: [{ id: "tests", name: "Tests", weight: null as never }], periods: ["p1"],
      items: [
        item({ id: "good", grade_pct: 95, score_pct: 95 }),
        item({ id: "bad", grade_pct: 60, score_pct: 60, due_at: ago(3) }),
        item({ id: "set", kind: "handin", points: 20, status: "missing", grade_pct: 0, due_at: ago(4) }),
      ],
      extra: [], to_come: [],
      times: { good: times(20), bad: times(2), set: times(1, true) },
      comparisons: true, hide_comparisons: false, seen_at: null, ...over,
    } as RawClassGrade,
    null,
    [],
  );
const classes: FamilyClass[] = [{ courseId: "chem", course: "Chemistry", period: "Period 2", teacher: "Ms. Rivera", missing: 1 }, { courseId: "art", course: "Art", period: "Period 5", teacher: "Mr. Cole", missing: 0 }];
const work = (w: Partial<ObservedWork> & { id: string }): ObservedWork => ({ courseId: "chem", kind: "practice", title: w.id, dueAt: ago(1), state: "past_due", started: false, excused: false, ...w });

test("missing: past due and not done, each once, latest due first, with whether it can still be handed in", () => {
  const got = missingWork(classes, [work({ id: "set", kind: "handin", dueAt: ago(4) }), work({ id: "ungraded" }), work({ id: "bad" }), work({ id: "done", state: "done" }), work({ id: "later", state: "open" })], new Map([["chem", grade()]]));
  assert.deepEqual(got.map((m) => [m.title, m.canHandIn, m.graded]), [["ungraded", null, false], ["set", true, true]]);
  assert.equal(missingWork(classes, [work({ id: "elsewhere", courseId: "gone" })], new Map()).length, 0);
});

test("practice that counts 100% is done; part credit, a lab, or no grades at all stays as it was", () => {
  const p = (id: string, grade_pct: number | null, status = "graded") => item({ id, kind: "practice", status, grade_pct, score_pct: grade_pct } as Partial<RawItem> & { id: string });
  const g = grade({ items: [p("full", 100), p("half", 50), p("none", 0, "missing")], times: {} });
  const list = [work({ id: "full", kind: "practice" }), work({ id: "half", kind: "practice" }), work({ id: "none", kind: "practice" }), work({ id: "full", kind: "lab" })];
  assert.deepEqual(settledWork(list, g).map((w) => w.state), ["done", "past_due", "past_due", "past_due"]);
  assert.deepEqual(settledWork(list, undefined), list);
});

test("a grade that fell 3 points or more in a week, and not a smaller fall", () => {
  const [d, ...rest] = gradeDrops(classes, new Map([["chem", grade()]]), NOW);
  assert.equal(rest.length, 0);
  assert.equal(d.course, "Chemistry");
  assert.ok(d.by >= 3);
  assert.equal(d.latest, ago(1));
  const small = grade({ items: [item({ id: "good", grade_pct: 95, score_pct: 95 }), item({ id: "bad", grade_pct: 91, score_pct: 91 })] });
  assert.deepEqual(gradeDrops(classes, new Map([["chem", small]]), NOW), []);
  assert.deepEqual(gradeDrops(classes, new Map([["chem", grade({ current_year: false })]]), NOW), []);
});

test("new scores: released and counted in the last week, newest first, never missing work", () => {
  const got = newScores(classes, new Map([["chem", grade()]]), new Map([["bad", "Ms. Rivera"]]), NOW);
  assert.deepEqual(got.map((s) => [s.title, s.note]), [["bad", "Ms. Rivera left a note"]]);
  assert.match(got[0].percent, /^60/);
  const hidden = grade({ items: [item({ id: "bad", grade_pct: 60, score_pct: 60, released: false })] });
  assert.deepEqual(newScores(classes, new Map([["chem", hidden]]), new Map(), NOW), []);
});

test("the line under a name says what's missing in words", () => {
  assert.deepEqual(studentLine(0, 0), { text: "Nothing missing", bad: false });
  assert.deepEqual(studentLine(2, 1), { text: "2 missing, 1 grade down", bad: true });
  assert.deepEqual(studentLine(0, 2), { text: "2 grades down", bad: true });
  assert.deepEqual(studentLine(1, 0, 1), { text: "1 missing, 1 absence", bad: true });
});

test("how far along coming work is", () => {
  const m = new Map([work({ id: "h", state: "done" }), work({ id: "s", state: "open", started: true }), work({ id: "n", state: "open" }), work({ id: "x", excused: true })].map((w) => [w.id, w]));
  const word = (kind: "practice" | "handin" | "quiz", id: string, excused = false) => progressWord({ kind, id, excused }, m);
  assert.equal(word("handin", "h"), "Handed in");
  assert.equal(word("practice", "h"), "Finished");
  assert.equal(word("practice", "s"), "Started");
  assert.equal(word("practice", "n"), "Not started");
  assert.equal(word("quiz", "q"), "Quiz");
  assert.equal(word("practice", "gone"), null);
  assert.equal(word("practice", "x"), "Excused");
  assert.equal(within([{ at: ago(-3) }, { at: ago(-9) }] as never, 7, NOW).length, 1);
  assert.deepEqual(["Kim Park", "Ana Maria Ruiz", "Cher"].map(initials), ["KP", "AR", "CH"]);
});

test("sign-in buttons show only once they're set up", () => {
  assert.deepEqual(signInProviders(""), []);
  assert.deepEqual(signInProviders(" Azure,google,apple"), ["google", "azure"]);
});
