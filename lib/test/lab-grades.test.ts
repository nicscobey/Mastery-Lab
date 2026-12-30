// Labs in a class (lib/lab-grades.ts) and the lab picker's list (lib/labs/registry.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { formatScore, labCountsText, labPeriodCounts, labStatusText, myLabAction, myLabProgressText } from "../lab-grades";
import { labRunHref, labsForPicker, labSourceLine, type LabInfo } from "../labs/registry";

test("scores and the teacher's status words", () => {
  assert.equal(formatScore(86), "86%");
  assert.equal(formatScore(87.5), "87.5%");
  assert.equal(labStatusText("graded"), "Handed in");
  assert.equal(labStatusText("handed_in"), "Handed in");
  assert.equal(labStatusText("missing"), "Missing");
  assert.equal(labStatusText("in_progress"), "In progress");
  assert.equal(labStatusText("not_started"), "Not started");
  assert.equal(labStatusText("score_pending"), "Handed in · score pending");
  assert.equal(labStatusText("late_score_pending"), "Handed in late · score pending");
  assert.equal(labStatusText("late"), "Late");
  assert.equal(labStatusText("complete"), "Complete");
});

test("a period's summary: done, in progress, not started, missing, average best score", () => {
  const counts = labPeriodCounts([
    { status: "handed_in", inProgress: true, bestPct: 80 },
    { status: "graded", inProgress: false, bestPct: 90 },
    { status: "in_progress", inProgress: true, bestPct: null },
    { status: "not_started", inProgress: false, bestPct: null },
    { status: "missing", inProgress: false, bestPct: 40 },
    { status: "score_pending", inProgress: false, bestPct: 10 }, // an earlier score: left out
    { status: "late_score_pending", inProgress: false, bestPct: 5 }, // left out, not missing; handed in (late)
  ]);
  assert.deepEqual(counts, { students: 7, done: 4, inProgress: 1, notStarted: 1, missing: 1, average: 70 });
  assert.equal(labCountsText(counts), "Done 4 of 7 · 1 in progress · 1 not started · 1 missing · average 70%");
  const more = labPeriodCounts([
    { status: "late", inProgress: false, bestPct: 60 },
    { status: "complete", inProgress: false, bestPct: 80 },
  ]);
  assert.equal(labCountsText(more), "Done 2 of 2 · average 70%");
  assert.equal(labCountsText(labPeriodCounts([])), "Done 0 of 0");
});

test("the student's row: Start, Resume with the trial, Done with the best score, Late, Past due", () => {
  const row = (status: Parameters<typeof myLabAction>[0]["status"], bestPct: number | null = null, inProgressLabel: string | null = null) => ({
    status,
    bestPct,
    inProgressLabel,
  });
  assert.deepEqual(myLabAction(row("not_started")), { kind: "button", text: "Start" });
  assert.deepEqual(myLabAction(row("in_progress", null, "Trial 2 of 3")), { kind: "button", text: "Resume" });
  assert.equal(myLabProgressText(row("in_progress", null, "Trial 2 of 3")), "Trial 2 of 3");
  assert.deepEqual(myLabAction(row("done", 86)), { kind: "done", text: "Done · 86%" });
  assert.equal(myLabProgressText(row("done", 86)), "Best score 86%");
  assert.deepEqual(myLabAction(row("score_pending", 60)), { kind: "done", text: "Handed in · score pending" });
  assert.equal(myLabProgressText(row("score_pending", 60)), "Your score will show soon");
  assert.deepEqual(myLabAction(row("late_score_pending")), { kind: "done", text: "Handed in late · score pending" });
  assert.equal(myLabProgressText(row("late_score_pending")), "Your score will show soon");
  assert.deepEqual(myLabAction(row("late", 70)), { kind: "done", text: "Late · 70%" });
  assert.deepEqual(myLabAction(row("missing")), { kind: "past_due", text: "Past due" });
  // Graded on completion: no %.
  assert.deepEqual(myLabAction({ ...row("done", 86), completion: true }), { kind: "done", text: "Done" });
  assert.deepEqual(myLabAction({ ...row("late", 70), completion: true }), { kind: "done", text: "Handed in late" });
  assert.equal(myLabProgressText(row("not_started")), null);
});

const lab = (id: string, subject: LabInfo["subject"], status: LabInfo["status"]) => ({ id, subject, status }) as LabInfo;

test("lab picker: the class's subject (available first, coming soon after), or every lab", () => {
  const labs = [lab("a", "chemistry", "coming_soon"), lab("b", "physics", "available"), lab("c", "chemistry", "available")];
  assert.deepEqual(labsForPicker("chemistry", false, labs).map((l) => l.id), ["c", "a"]);
  assert.deepEqual(labsForPicker("biology", false, labs), []);
  assert.deepEqual(labsForPicker("biology", true, labs).map((l) => l.id), ["b", "c", "a"]);
  assert.equal(labSourceLine({ minutes: 40 }), "From STEMwise · 40 min");
});

test("an assigned lab opens in guided mode with its assignment", () => {
  assert.equal(labRunHref("titration", "guided", { assignment: "x" }), "/labs/titration/lab?mode=guided&assignment=x");
  // On a student's page the link says whose page it is.
  assert.equal(labRunHref("titration", "guided", { assignment: "x", me: "kim" }), "/labs/titration/lab?mode=guided&assignment=x&for=kim");
  assert.equal(labRunHref("titration", "free_play", { assignment: "x" }), "/labs/titration/lab?mode=free");
});

test("excused students are out of a period's counts and average", () => {
  assert.equal(labStatusText("excused"), "Excused");
  const rows = [
    { status: "graded" as const, inProgress: false, bestPct: 80 },
    { status: "excused" as const, inProgress: true, bestPct: 20 },
  ];
  assert.deepEqual(labPeriodCounts(rows), labPeriodCounts(rows.slice(0, 1)));
});
