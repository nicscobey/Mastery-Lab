import { test } from "node:test";
import assert from "node:assert/strict";
import { cellChanged, cellGrade, itemWords, realScore, type ClassGradeItem } from "@/lib/class-grade";
import { canEnter, cellLook, editText, entryFor, latePointsFor, lookText, percentHint, readTyped, statusFor, undoOf, withEntry, type Entry, type Pick } from "@/lib/grade-entry";
import { hasStatus } from "@/lib/grade-filters";
import { gradesCsv, isLate, isMissing, type GradeCell } from "@/lib/grades";
import { DEFAULT_LATE_POLICY, type LatePolicy } from "@/lib/late-policy";
import type { GradeMark, ScoreChange } from "@/lib/score-changes";

const TEN = { as: "points" as const, worth: 10 };
const PCT = { as: "percent" as const, worth: 10 };
const policy: LatePolicy = { ...DEFAULT_LATE_POLICY, late_on: true, late_percent: 10, missing_on: true, missing_percent: 50 };

const cell = (over: Partial<GradeCell>): GradeCell => {
  const c: GradeCell = {
    kind: "handin", assignmentId: "a", periodId: "p", reviewId: null, reportAttemptId: null, mode: "graded", status: "graded",
    gradePct: null, currentPct: 0, latePct: null, skillsProficient: 0, skillsTotal: 0, opensAt: "2026-12-01T00:00:00Z", ...over,
  };
  return { ...c, changed: cellChanged(c) };
};
const change = (c: Partial<ScoreChange>): ScoreChange => ({ filled: null, curve: null, set: null, mark: null, ...c });
const mark = (is: GradeMark["is"], percent = 0, over = true): GradeMark => ({ is, percent, over });
const graded = (pct: number, over: Partial<GradeCell> = {}) => cell({ gradePct: pct, currentPct: pct, ...over });
const missing = (over: Partial<GradeCell> = {}) => cell({ status: "missing", gradePct: 0, ...over });
/** 90% handed in two days late, 20 off. */
const late = (over: Partial<GradeCell> = {}) => cell({ status: "late", gradePct: 70, currentPct: 90, latePct: 90, lateDeduction: 20, policyOn: true, ...over });
const enter = (c: GradeCell, pick: Pick, p: LatePolicy | null = null) => {
  const e = entryFor(c, pick, p);
  assert.ok(e, "something to save");
  return withEntry(c, e);
};
const score = (pct: number): Pick => ({ is: "score", pct });
const status = (s: "none" | "late" | "missing" | "excused"): Pick => ({ is: "status", status: s });

test("what's typed: points, out of the points, a percent, a status, or nothing", () => {
  assert.deepEqual(readTyped(" 8 ", TEN), { is: "score", pct: 80 });
  assert.deepEqual(readTyped("8.5/10", TEN), { is: "score", pct: 85 });
  assert.deepEqual(readTyped("80%", TEN), { is: "score", pct: 80 });
  assert.deepEqual(readTyped(".5", TEN), { is: "score", pct: 5 });
  assert.deepEqual(readTyped("80", PCT), { is: "score", pct: 80 });
  assert.deepEqual(readTyped("8/10", PCT), { is: "score", pct: 80 });
  assert.deepEqual(readTyped("12", TEN), { is: "score", pct: 120 }, "extra points");
  for (const [text, s] of [["ex", "excused"], ["EX", "excused"], ["Excused", "excused"], ["MI", "missing"], ["m", "missing"], ["la", "late"]] as const) {
    assert.deepEqual(readTyped(text, TEN), { is: "status", status: s });
  }
  for (const nothing of ["", "  ", "-", "—"]) assert.deepEqual(readTyped(nothing, TEN), { is: "own" });
  const error = (text: string, show = TEN as typeof TEN | typeof PCT) => {
    const r = readTyped(text, show);
    return r.is === "error" ? r.message : JSON.stringify(r);
  };
  assert.equal(error("21"), "That's more than twice the 10 points it's worth.");
  assert.equal(error("201%"), "That's more than 200%.");
  assert.match(error("8/12"), /worth 10 points/);
  assert.match(error("8,5"), /out of 10/);
  assert.match(error("-3"), /out of 10/);
  assert.match(error("8x", PCT), /percent/);
  assert.equal(error("abc"), "Use EX, MI or LA for a status.");
  assert.deepEqual([statusFor("e"), statusFor("late"), statusFor("z"), statusFor("")], ["excused", "late", null, null]);
});

test("70 out of 300 stays 70", () => {
  const show = { as: "points" as const, worth: 300 };
  const c = enter(graded(50), readTyped("70", show) as Pick);
  assert.equal(cellLook(c, show).main, "70 / 300");
  assert.equal(editText(c, show), "70");
});

test("typed over a real score: it's the score, until it's taken away", () => {
  const c = graded(70);
  assert.deepEqual(entryFor(c, score(80), null), { set: 80 });
  const now = enter(c, score(80));
  assert.deepEqual([cellGrade(now), realScore(now)], [80, 80]);
  assert.deepEqual(cellLook(now, TEN), { main: "8 / 10", pct: 80, status: null, word: null, notes: [], entered: true });
  assert.deepEqual(entryFor(now, { is: "own" }, null), { set: null });
  assert.equal(entryFor(now, score(80), null), null, "the same again");
  assert.equal(entryFor(c, { is: "own" }, null), null, "nothing to go back from");
  assert.equal(cellGrade({ ...now, gradePct: 95, currentPct: 95 }), 80, "graded again since: it stays");
});

test("typed where there's no score: a real one takes over", () => {
  const c = cell({ status: "score_pending" });
  const e = entryFor(c, score(80), null);
  assert.deepEqual(e, { fill: 80 });
  const now = withEntry(c, e!);
  assert.equal(cellGrade(now), 80);
  assert.equal(cellGrade({ ...now, status: "graded", gradePct: 60, currentPct: 60 }), 60);
});

test("Missing: a score takes it away, a 0 keeps it, and work handed in ends both", () => {
  const typed = enter(missing(), score(80));
  assert.deepEqual([cellGrade(typed), isMissing(typed), cellLook(typed, TEN).status], [80, false, null]);
  const zero = enter(missing({ gradePct: 50, policyOn: true }), score(0));
  assert.deepEqual([cellGrade(zero), isMissing(zero)], [0, true]);
  assert.equal(entryFor(missing(), score(0), null), null, "already 0");
  const handedIn = { ...typed, status: "graded" as const, gradePct: 65, currentPct: 65 };
  assert.deepEqual([cellGrade(handedIn), cellLook(handedIn, TEN).entered], [65, false]);
  const marked = enter(cell({ status: "not_started" }), status("missing"), policy);
  assert.deepEqual([cellGrade(marked), isMissing(marked)], [50, true], "as much as the class's missing work");
  const later = { ...marked, status: "graded" as const, gradePct: 90, currentPct: 90 };
  assert.deepEqual([cellGrade(later), isMissing(later)], [90, false]);
  const none = enter(missing(), status("none"));
  assert.deepEqual([cellGrade(none), isMissing(none), cellLook(none, TEN).main], [null, false, "No score"]);
  assert.deepEqual(entryFor(none, status("missing"), null), { mark: null }, "back to how it was");
});

test("Missing on a score only says so: the score counts", () => {
  const c = enter(graded(80), status("missing"), policy);
  assert.equal(cellGrade(c), 80);
  assert.deepEqual(cellLook(c, TEN), { main: "8 / 10", pct: 80, status: "missing", word: "Missing", notes: [], entered: true });
  assert.equal(isMissing(enter(c, score(60))), true);
});

test("Late: points off with the class's policy, none without one, and never off a typed number", () => {
  const marked = enter(graded(80), status("late"), policy);
  assert.deepEqual([cellGrade(marked), lookText(cellLook(marked, TEN))], [70, "7 / 10, Late −10%"]);
  assert.equal(cellGrade(enter(graded(80), status("late"), null)), 80);
  assert.equal(cellGrade(enter(marked, { is: "late", off: false }, policy)), 80);
  const typed = enter(marked, score(75), policy);
  assert.deepEqual([cellGrade(typed), isLate(typed)], [75, true]);
  // Late already, 20 off for two days.
  assert.equal(latePointsFor(late(), policy), 20);
  assert.equal(entryFor(late(), status("late"), policy), null);
  assert.equal(cellGrade(enter(late(), { is: "late", off: false }, policy)), 90);
  const onTime = enter(late(), status("none"), policy);
  assert.deepEqual([cellGrade(onTime), isLate(onTime)], [90, false]);
  const over = enter(late(), score(85), policy);
  assert.deepEqual([cellGrade(over), lookText(cellLook(over, TEN))], [85, "8.5 / 10, Late"]);
  assert.equal(cellGrade(enter(over, { is: "late", off: true }, policy)), 65);
  // Never under the lowest late grade.
  assert.equal(cellGrade(enter(graded(55), status("late"), { ...policy, lowest_percent: 50 })), 50);
  const early = enter(cell({ status: "not_started" }), status("late"), policy);
  assert.deepEqual([cellGrade(early), cellLook(early, TEN).main], [null, "Late"]);
});

test("late work in a class with no late policy counts as 0, and says so, until the teacher says otherwise", () => {
  const c = cell({ status: "late", gradePct: 0, currentPct: 86, latePct: 86 });
  assert.deepEqual([cellGrade(c), cellLook(c)], [0, { main: "86%", pct: 86, status: "late", word: "Late", notes: ["Counts as 0"], entered: false }]);
  const counted = enter(c, { is: "late", off: false });
  assert.deepEqual([cellGrade(counted), cellLook(counted).notes], [86, []]);
  const done = cell({ kind: "lab", completion: true, status: "late", gradePct: 0 });
  assert.equal(cellLook(done).main, "Late");
  assert.equal(cellGrade(enter(done, { is: "late", off: false })), 100, "a completion lab that's done");
});

test("Excused: only the word; the score is kept and comes back", () => {
  const c = enter(graded(80), status("excused"));
  assert.deepEqual(cellLook(c, TEN), { main: "Excused", pct: null, status: "excused", word: null, notes: [], entered: false });
  assert.deepEqual([cellGrade(c), editText(c, TEN), entryFor(c, status("excused"), null)], [null, "EX", null]);
  assert.deepEqual(entryFor(c, status("none"), null), { excused: false });
  assert.equal(cellGrade(enter(c, status("none"))), 80);
  assert.deepEqual(entryFor(c, score(90), null), { excused: false, set: 90 });
  assert.deepEqual(entryFor(cell({ status: "excused", keptPct: null }), score(90), null), { excused: false, fill: 90 });
});

test("typing clears a student's curve; a later one adds to what was typed", () => {
  const c = graded(70, { change: change({ curve: { add: 5, over: false } }) });
  assert.deepEqual(entryFor(c, score(90), null), { set: 90, curve: null });
  const both = graded(70, { change: change({ set: 90, curve: { add: 5, over: false } }) });
  assert.deepEqual([cellGrade(both), realScore(both), cellLook(both, TEN).notes], [95, 90, ["Curved · was 9 / 10"]]);
});

test("Undo puts back exactly what was there", () => {
  const cells = [
    graded(70), missing(), late(), graded(70, { change: change({ curve: { add: 5, over: true } }) }),
    graded(70, { change: change({ set: 90, mark: mark("late", 10) }) }), cell({ status: "excused", keptPct: 80, change: change({ set: 40 }) }),
    missing({ change: change({ filled: 50 }) }), missing({ change: change({ filled: 50, byHand: true }) }),
  ];
  const picks: Pick[] = [score(33), status("late"), status("missing"), status("excused"), status("none"), { is: "own" }];
  for (const c of cells) {
    for (const p of picks) {
      const e = entryFor(c, p, policy);
      if (!e) continue;
      const back = withEntry(withEntry(c, e), undoOf(c, e));
      assert.deepEqual(back.change, { ...change({}), ...c.change }, JSON.stringify([c.status, p]));
      assert.equal(back.status === "excused", c.status === "excused");
    }
  }
  // Typed over a filled-in score: Undo says it was filled in, not typed.
  assert.deepEqual(undoOf(missing({ change: change({ filled: 50 }) }), { fill: 80 }), { fill: 50, fill_by_hand: false });
  assert.equal(withEntry(missing(), { fill: 80 }).change?.byHand, true);
  assert.deepEqual(undoOf(graded(1), { note: "<p>B</p>" } as Entry, "<p>A</p>"), { note: "<p>A</p>" });
});

test("only graded work a student has can be typed over", () => {
  assert.deepEqual([canEnter(null), canEnter(cell({ mode: "formative" })), canEnter(graded(5))], [false, false, true]);
});

test("filters and the export go by what the teacher picked", () => {
  const notMissing = enter(missing(), status("none"));
  const typed = enter(cell({ status: "not_started" }), score(80));
  assert.deepEqual([hasStatus(notMissing, "missing"), hasStatus(typed, "not_started"), hasStatus(typed, "graded")], [false, false, true]);
  assert.equal(hasStatus(enter(graded(80), status("late")), "late"), true);
  assert.equal(hasStatus(enter(late(), status("none")), "late"), false);
  const cells = [notMissing, typed, enter(graded(80), status("missing")), enter(late(), status("none"))];
  const csv = gradesCsv({ columns: cells.map((_, i) => ({ title: `W${i}` })), rows: [{ name: "Ana", period: "P1", cells }], averageLabel: null });
  assert.equal(csv.split("\r\n")[1], "Ana,P1,,80,80,90,1,0");
});

test("the student's words", () => {
  const item = { graded: true, status: "graded", gradePct: 72, scorePct: 72, lateDeduction: 0, dueAt: null, policyOn: true } as ClassGradeItem;
  const words = (over: Partial<ClassGradeItem>, c: Partial<ScoreChange>) => {
    const w = itemWords({ ...item, ...over, change: change(c) });
    return [w.main, w.note, w.tone];
  };
  const none = { status: "missing", gradePct: 0, scorePct: null } as const;
  assert.deepEqual(words({}, { set: 90 }), ["90%", "Entered by your teacher", "grade"]);
  assert.deepEqual(words({}, { mark: mark("missing") }), ["72%", "Marked missing by your teacher", "missing"]);
  assert.deepEqual(words({}, { mark: mark("late", 10) }), ["62%", "Late: 10% off", "late"]);
  assert.deepEqual(words({}, { set: 90, mark: mark("late") }), ["90%", "Entered by your teacher. Late", "late"]);
  assert.deepEqual(words(none, { mark: mark("none", 0, false) }), ["No score yet", "Doesn’t count for or against you", "waiting"]);
  assert.deepEqual(words({ ...none, status: "not_started", gradePct: null }, { mark: mark("missing", 50, false) }), ["Missing", "Counts as 50%", "missing"]);
  assert.deepEqual(words({ status: "score_hidden" }, { set: 90 })[0], "Handed in");
});

test("practice under way: the score so far, its skills under it, and no score to type over yet", () => {
  const practice = cell({ kind: "practice", status: "in_progress", currentPct: 15, skillsTotal: 2 });
  const look = cellLook(practice, { as: "percent", worth: 10 });
  assert.deepEqual([look.main, look.notes, look.pct], ["15% so far", ["0 of 2 skills"], null]);
  assert.equal(editText(practice, { as: "percent", worth: 10 }), "");
  // Other work under way has no score so far.
  assert.deepEqual([cellLook(cell({ kind: "lab", status: "in_progress" })).main, cellLook(cell({ kind: "lab", status: "in_progress" })).notes], ["In progress", []]);
});

test("under a percent cell: a number that could be points says what it will be", () => {
  assert.equal(percentHint("", 10), "A percent, such as 80, or points, such as 8/10");
  assert.equal(percentHint("8", 10), "8 is 8%. For points, type 8/10");
  assert.equal(percentHint("80", 10), "A percent, such as 80, or points, such as 8/10");
  assert.equal(percentHint("8/10", 10), "A percent, such as 80, or points, such as 8/10");
  assert.equal(percentHint("80", 100), "A percent, such as 80, or points, such as 80/100");
  assert.equal(percentHint("8", 0), "A percent, such as 80");
});
