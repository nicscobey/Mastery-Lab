// Unit videos V3: the Results tab's rules (lib/video-results.ts) and an
// excused video in the gradebook (lib/grades.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { cellText, countedGrade, gradesCsv, type GradeCell } from "@/lib/grades";
import {
  applyLabel,
  heatStrip,
  NEAR_DUE_MS,
  notStartedNearDue,
  pendingText,
  questionResult,
  reflectionAnswers,
  resultTiles,
  studentTries,
  type ResultStudent,
  type VideoAnswer,
} from "@/lib/video-results";

const student = (over: Partial<ResultStudent> = {}): ResultStudent => ({
  studentId: "s",
  assignmentId: "va",
  status: "not_started",
  questionsDone: 0,
  pointsEarned: 0,
  pointsPossible: 3,
  finishedAt: null,
  excused: false,
  effectiveDueAt: null,
  ...over,
});
const ans = (over: Partial<VideoAnswer>): VideoAnswer => ({
  assignmentId: "va",
  questionId: "q",
  studentId: "s1",
  try: 1,
  choiceId: null,
  text: null,
  correctThen: false,
  at: "2026-12-17T10:00:00Z",
  ...over,
});

test("tiles: finished, started, not started and the average of those who finished; excused students aren't counted", () => {
  const tiles = resultTiles(
    [
      student({ studentId: "a", status: "watched", questionsDone: 3, pointsEarned: 3, finishedAt: "x" }),
      student({ studentId: "b", status: "in_progress", questionsDone: 3, pointsEarned: 1.5, finishedAt: "x" }),
      student({ studentId: "c", status: "in_progress", questionsDone: 1 }),
      student({ studentId: "d" }),
      student({ studentId: "e", excused: true }),
    ],
    3,
  );
  assert.deepEqual(tiles, { finished: 2, started: 1, notStarted: 1, averagePct: 75, of: 4 });
  // No questions: finished means watched to the end, and there's no average.
  const plain = resultTiles([student({ status: "watched", pointsPossible: 0 }), student({ status: "in_progress", pointsPossible: 0 })], 0);
  assert.deepEqual(plain, { finished: 1, started: 1, notStarted: 0, averagePct: null, of: 2 });
});

test("a question's results: right on the first try (by the right answer now) and the most common wrong answer", () => {
  const q = {
    id: "q",
    choices: [
      { id: "r", body: "Right" },
      { id: "w1", body: "Wrong one" },
      { id: "w2", body: "Wrong two" },
    ],
    correctIndex: 0,
  };
  const answers = [
    ans({ studentId: "a", choiceId: "r" }),
    ans({ studentId: "b", choiceId: "w1" }),
    ans({ studentId: "b", try: 2, choiceId: "w2" }),
    ans({ studentId: "c", choiceId: "w2" }),
    ans({ studentId: "d", choiceId: "w2", questionId: "other" }),
  ];
  const r = questionResult(q, answers);
  assert.equal(r.tried, 3);
  assert.equal(Math.round(r.rightFirstPct!), 33);
  assert.deepEqual(r.commonWrong, { body: "Wrong two", count: 2 });
  assert.deepEqual(questionResult(q, []), { tried: 0, rightFirstPct: null, commonWrong: null });
  // A new right answer counts at once: w2 is right now.
  assert.equal(Math.round(questionResult({ ...q, correctIndex: 2 }, answers).rightFirstPct!), 33);
});

test("written answers come with names, in name order; a student's tries in order", () => {
  const names = new Map([
    ["s1", "Zoe"],
    ["s2", "Ada"],
  ]);
  const written = reflectionAnswers("q", [ans({ studentId: "s1", text: "Friction" }), ans({ studentId: "s2", text: "Gravity" }), ans({ studentId: "s3", choiceId: "x" })], names);
  assert.deepEqual(
    written.map((w) => [w.name, w.text]),
    [
      ["Ada", "Gravity"],
      ["Zoe", "Friction"],
    ],
  );
  const tries = studentTries([ans({ try: 2, choiceId: "b" }), ans({ try: 1, choiceId: "a" }), ans({ studentId: "x" })], "s1", "va", "q");
  assert.deepEqual(
    tries.map((t) => t.try),
    [1, 2],
  );
});

test("the rewatch strip: one part per 5 seconds of what students watch, darker where more rewatched", () => {
  // Three students; parts 0–5 s, 5–10 s, 10–15 s, 15–20 s. Only 2+ views count as rewatched.
  const strip = heatStrip(
    [
      [1, 2, 3, 1],
      [1, 1, 2, 0],
      [1, 1, 1, 0],
    ],
    { start: 5, end: 20 },
  );
  assert.equal(strip.parts.length, 3, "the trimmed part only");
  assert.deepEqual(
    strip.parts.map((p) => [p.from, p.to, p.rewatched, p.level]),
    [
      [5, 10, 1, 2],
      [10, 15, 2, 4],
      [15, 20, 0, 0],
    ],
  );
  assert.equal(strip.most, 2);
  assert.equal(strip.parts[1].label, "0:10–0:15: 2 students rewatched");
  assert.equal(heatStrip([], { start: 0, end: 10 }).most, 0);
});

test("needs attention: not started, due within 2 days (not past due, not excused, not started already)", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const soon = new Date(now + NEAR_DUE_MS - 60_000).toISOString();
  const later = new Date(now + NEAR_DUE_MS + 60_000).toISOString();
  const past = new Date(now - 60_000).toISOString();
  const found = notStartedNearDue(
    [
      student({ studentId: "a", effectiveDueAt: soon }),
      student({ studentId: "b", effectiveDueAt: later }),
      student({ studentId: "c", effectiveDueAt: past }),
      student({ studentId: "d", effectiveDueAt: soon, status: "in_progress" }),
      student({ studentId: "e", effectiveDueAt: soon, excused: true }),
      student({ studentId: "f", effectiveDueAt: soon, questionsDone: 1 }),
      student({ studentId: "g", effectiveDueAt: null }),
    ],
    now,
  );
  assert.deepEqual(
    found.map((s) => s.studentId),
    ["a"],
  );
});

test('"Not applied yet" words and the Apply button', () => {
  assert.equal(pendingText(3), "This changes 3 students' scores.");
  assert.equal(pendingText(1), "This changes 1 student's score.");
  assert.match(pendingText(0), /^No score students have now would change/);
  assert.equal(applyLabel(3), "Apply to 3 scores");
  assert.equal(applyLabel(1), "Apply to 1 score");
  assert.equal(applyLabel(0), "Apply");
});

test("an excused video: \"Excused\" in the gradebook, out of averages, empty in the CSV", () => {
  const cell: GradeCell = {
    kind: "video",
    assignmentId: "va",
    periodId: "p",
    reviewId: null,
    reportAttemptId: null,
    mode: "graded",
    status: "excused",
    gradePct: null,
    currentPct: 40,
    latePct: null,
    skillsProficient: 0,
    skillsTotal: 0,
    opensAt: "2026-12-01T00:00:00Z",
    policyOn: true,
  };
  assert.deepEqual(cellText(cell), { main: "Excused", late: null });
  assert.equal(countedGrade(cell), null);
  const csv = gradesCsv({ columns: [{ title: "Video" }], rows: [{ name: "Ada", period: "P1", cells: [cell] }], averageLabel: "Average" });
  assert.equal(csv.split("\r\n")[1], "Ada,P1,,,0,0");
});
