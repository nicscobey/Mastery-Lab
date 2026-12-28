import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { classGrade, itemGrade, type ClassGradeItem } from "@/lib/class-grade";
import { DEFAULT_LETTERS } from "@/lib/letters";
import { noScore } from "@/lib/score-changes";
import { toStudentClassGrade, type RawClassGrade, type RawItem } from "@/lib/student-class-grade";
import { aboutStudent, firstGoal, goalsFor, gradeWith, groupOf, isNew, missingAtMost, need, nextSteps, pointsAt, pretendPercents, scoreGroups, stillToCome, typedPoints, weekChange, weekChangeText } from "@/lib/what-if";

const NOW = Date.parse("2026-11-16T12:00:00Z");
const DAY = 86400000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

type Row = Partial<RawItem> & { id: string };
const item = ({ id, ...r }: Row): RawItem => ({
  kind: "test", item_id: id, activity_id: `a-${id}`, class_id: "p1", category_id: "tests", title: id, test_kind: "test", lab_id: null, graded: true, points: 100,
  opens_at: ago(30), due_at: ago(10), status: "graded", grade_pct: null, score_pct: null, released: true, term: null, part: null, ...r,
});
const times = (t: Partial<{ counted_at: string; changed_at: string; can_hand_in: boolean; most: number | null; skills: number; skills_done: number }>) => ({
  handed_at: null, counted_at: null, changed_at: null, can_hand_in: false, most: null, skills: null, skills_done: null, ...t,
});
const page = (over: Partial<RawClassGrade> = {}) =>
  toStudentClassGrade(
    {
      current_year: true, terms: null, weighted: true,
      letters: { scale: DEFAULT_LETTERS.scale, round_up: true },
      categories: [{ id: "tests", name: "Tests", weight: 60 }, { id: "hw", name: "Homework", weight: 40 }],
      periods: ["p1"],
      items: [
        item({ id: "u3", grade_pct: 91, score_pct: 91, due_at: ago(6) }),
        item({ id: "u2", grade_pct: 81, score_pct: 81 }),
        item({ id: "set", kind: "handin", category_id: "hw", points: 20, status: "missing", grade_pct: 0, due_at: ago(4) }),
        item({ id: "ions", kind: "practice", category_id: "hw", points: 20, grade_pct: 100, score_pct: 100, due_at: ago(20) }),
        item({ id: "mole", kind: "practice", category_id: "hw", points: 10, status: "in_progress", score_pct: 50, due_at: ago(-2) }),
      ],
      extra: [],
      to_come: [item({ id: "u4", status: "not_started", due_at: ago(-20) })],
      times: {
        u3: times({ counted_at: ago(5) }), u2: times({ counted_at: ago(9) }), set: times({ counted_at: ago(8), can_hand_in: true, most: 90 }),
        ions: times({ counted_at: ago(20) }), mole: times({ skills: 3, skills_done: 1 }),
      },
      comparisons: true, hide_comparisons: false, seen_at: ago(6),
      ...over,
    },
    null,
    [],
  );
const g = page();

test("the same rules as the database's: every score case", () => {
  type Case = { status: ClassGradeItem["status"]; grade: number | null; score: number | null; late: number; policy: boolean; filled: number | null; curve: number | null; over: boolean; set: number | null; mark: "missing" | "late" | "none" | null; markPercent: number; markOver: boolean; counts: number | null };
  const cases = JSON.parse(readFileSync("supabase/tests/fixtures/score-cases.json", "utf8")) as Case[];
  assert.ok(cases.length > 200);
  for (const c of cases) {
    const change = c.filled === null && c.curve === null && c.set === null && c.mark === null ? null : {
      filled: c.filled, curve: c.curve === null ? null : { add: c.curve, over: c.over }, set: c.set,
      mark: c.mark === null ? null : { is: c.mark, percent: c.markPercent, over: c.markOver },
    };
    // The comparison leaves out work with no score, even where it counts as 0.
    const got = c.status === "excused" || (noScore(c.status) && c.set === null) ? null
      : itemGrade({ graded: true, status: c.status, gradePct: c.grade, scorePct: c.score, change, policyOn: c.policy, lateDeduction: c.late });
    assert.equal(got === null ? null : Math.round(got * 100) / 100, c.counts, JSON.stringify(c));
  }
});

test("the grade is the one classGrade works out, and swapping nothing changes nothing", () => {
  const near = (n: number | null, want: number) => assert.ok(n !== null && Math.abs(n - want) < 1e-9, `${n} is not ${want}`);
  near(g.grade.overall, 0.6 * 86 + 0.4 * 50);
  assert.deepEqual(gradeWith(g, new Map()), g.grade);
  near(gradeWith(g, new Map([["a-u4", 100]])).overall, 0.6 * (272 / 3) + 0.4 * 50);
  assert.equal(classGrade(g.setup, []).overall, null);
});

test("since last week: without the scores that came in", () => {
  const c = weekChange(g, NOW)!;
  assert.deepEqual([Math.round(c.by * 10) / 10, c.from], [3, ["u3"]]);
  assert.equal(weekChangeText(c), "Up 3% since last week, from u3.");
  assert.equal(weekChangeText(c, false), "Up 3% since last week");
  assert.equal(weekChangeText({ by: -0.6, from: ["a", "b", "c"] }), "Down 0.6% since last week, from a and 2 more.");
  assert.equal(weekChangeText(weekChange(g, NOW + 30 * DAY)!), "No change since last week.");
  // A change to an older score: back to what it was.
  const curved = page({ items: [item({ id: "u2", grade_pct: 80, score_pct: 80, curve: 5 })], times: { u2: times({ counted_at: ago(20), changed_at: ago(1) }) } });
  assert.equal(weekChange(curved, NOW)!.by, 5);
  // A drop names what lowered it, not a good score from the same week.
  const both = page({
    items: [item({ id: "old", grade_pct: 80 }), item({ id: "good", grade_pct: 100 }), item({ id: "bad", grade_pct: 20 })],
    times: { old: times({ counted_at: ago(20) }), good: times({ counted_at: ago(2) }), bad: times({ counted_at: ago(1) }) },
  });
  assert.deepEqual(weekChange(both, NOW)!.from, ["bad", "good"]);
  assert.match(weekChangeText(weekChange(both, NOW)!), /^Down .* from bad and 1 more\.$/);
  // Everything is from this week: nothing to compare with.
  assert.equal(weekChange(page({ items: [item({ id: "u3", grade_pct: 91 })] }), NOW), null);
});

test("what to do next: missing work, then practice, with what each adds", () => {
  const steps = nextSteps(g);
  assert.deepEqual(steps.map((s) => [s.item.itemId, s.why, Math.round(s.gain! * 10) / 10]), [["set", "missing", 18], ["mole", "practice", 4]]);
  assert.equal(steps[0].to!.letter, "A−");
  assert.deepEqual(steps[1].skills, { done: 1, total: 3 });
  // The teacher decides what late work earns: no number.
  const open = page({ times: { set: times({ can_hand_in: true }) } });
  assert.deepEqual(nextSteps(open).map((s) => [s.item.itemId, s.gain]), [["set", null]]);
  // Too late, a score the teacher typed, or a period they've left: not a next step.
  assert.deepEqual(nextSteps(page({ times: {  set: times({}) } })), []);
  assert.deepEqual(nextSteps(page({ periods: ["p2"] })), []);
  assert.deepEqual(nextSteps(page({ items: [item({ id: "set", status: "missing", grade_pct: 0, set: 40 })] })), []);
});

test("what to do next: the skills a score cost points on, by the points they earn back", () => {
  const left = (over = {}) => ({ periodTestId: "u3", left: 2, points: 4.5, possible: 100, until: null, ...over });
  const missed = (p: Partial<RawClassGrade>, m = left()) => nextSteps(page(p), [m]).find((s) => s.why === "missed");
  // 91 becomes 95.5, with the other test at 81: 2.25 of the tests' average.
  const step = nextSteps(g, [left()]).find((s) => s.why === "missed")!;
  assert.equal(step.item.itemId, "u3");
  assert.ok(Math.abs(step.gain! - (gradeWith(g, new Map([["a-u3", 95.5]])).overall! - g.grade.overall!)) < 1e-9);
  // Never past 100%.
  assert.equal(missed({ items: [item({ id: "u3", grade_pct: 98, score_pct: 98 })] })!.to!.overall, 100);
  // Points that add nothing: still listed, after the ones that do.
  assert.deepEqual([missed({}, left({ points: 0 }))!.gain, missed({ items: [item({ id: "u3", grade_pct: 91, score_pct: 91, category_id: null })] })!.gain], [null, null]);
  assert.equal(nextSteps(g, [left({ points: 0 })]).at(-1)!.why, "missed");
  // Excused, a period they've left, or a score that isn't on this page.
  assert.equal(missed({ items: [item({ id: "u3", status: "excused" })] }), undefined);
  assert.equal(missed({ periods: ["p2"] }), undefined);
  assert.equal(missed({}, left({ periodTestId: "other" })), undefined);
});

test("what a goal takes: the lowest whole percent that reaches it", () => {
  const goals = goalsFor(g.setup.letters);
  assert.deepEqual(goals.slice(0, 2), [{ from: 93, label: "A (93%)", name: "an A" }, { from: 90, label: "A− (90%)", name: "an A−" }]);
  assert.equal(firstGoal(g, goals).name, "a C");
  assert.deepEqual(stillToCome(g).map((i) => i.itemId).sort(), ["mole", "u4"]);
  for (const goal of goals) {
    const n = need(g, goal)!;
    const at = (p: number) => gradeWith(g, new Map([["a-u4", p], ["a-mole", p]]));
    if (n.percent === undefined) {
      assert.ok(at(100).overall! < goal.from && n.best === at(100).overall);
    } else {
      assert.ok(goals.findIndex((x) => x === goal) >= g.setup.letters!.scale.findIndex((r) => r.letter === at(n.percent!).letter), `${goal.label} at ${n.percent}`);
      if (n.percent > 0) assert.ok(g.setup.letters!.scale.findIndex((r) => r.letter === at(n.percent! - 1).letter) > goals.indexOf(goal), "one less isn't enough");
    }
  }
  const b = goals.find((x) => x.name === "a B−")!;
  assert.equal(need(g, b)!.percent, undefined);
  const { items, instead } = missingAtMost(g);
  assert.deepEqual([items.map((i) => i.itemId), [...instead]], [["set"], [["a-set", 90]]]);
  assert.ok(need(g, b, instead)!.percent! < 100);
  assert.equal(need(page({ items: [item({ id: "u3", grade_pct: 91 })], to_come: [] }), b), null);
  // No letters: plain percents.
  assert.equal(goalsFor(null)[1].label, "90%");
});

test("pretend scores stay from 0 to what it's worth", () => {
  assert.deepEqual([typedPoints("12.5", 20), typedPoints("30", 20), typedPoints("-1", 20), typedPoints("", 20), typedPoints("x", 20), typedPoints("7,5", 20)], [12.5, 20, 0, null, null, 7.5]);
  assert.deepEqual([...pretendPercents(g.items, { "a-set": "18", "a-u3": "" })], [["a-set", 90]]);
  assert.deepEqual([pointsAt({ points: 20 }, 92), pointsAt({ points: 7.5 }, 100), pointsAt({ points: 100 }, 0)], [19, 7.5, 0]);
});

test("the list: groups, sorting and New", () => {
  const ids = (x: ReturnType<typeof scoreGroups>) => x.map((s) => [s.id, s.items.map((i) => i.itemId)]);
  assert.deepEqual(ids(scoreGroups(g, null, "new", false)), [["missing", ["set"]], ["scored", ["u3", "u2", "ions"]], ["later", ["mole", "u4"]]]);
  assert.deepEqual(ids(scoreGroups(g, "tests", "low", true)), [["later", ["u4"]], ["scored", ["u2", "u3"]]]);
  const handedIn = item({ id: "x", status: "score_pending" });
  assert.equal(groupOf(page({ items: [handedIn] }).items[0]), "waiting");
  assert.equal(groupOf(page({ items: [item({ id: "x", status: "score_hidden" })] }).items[0]), "waiting");
  assert.equal(groupOf(page({ items: [item({ id: "x", status: "excused" })] }).items[0]), "scored");
  assert.deepEqual(g.items.filter((i) => isNew(g, i)).map((i) => i.itemId), ["u3"]);
  assert.deepEqual(page({ seen_at: null }).items.filter((i) => isNew(page({ seen_at: null }), i)), [], "the first visit marks nothing");
});

test("words for an observer", () => {
  assert.equal(aboutStudent("Dropped for now. You can still hand it in.", "Kim"), "Dropped for now. Kim can still hand it in.");
  assert.equal(aboutStudent("Your teacher hasn’t shared this score yet", "Kim"), "The teacher hasn’t shared this score yet");
  assert.equal(aboutStudent("You got 97.5%. Late work counts as 0 here until your teacher decides.", "Kim"), "Kim got 97.5%. Late work counts as 0 here until the teacher decides.");
  assert.equal(aboutStudent("Curved by your teacher", null), "Curved by your teacher");
});
