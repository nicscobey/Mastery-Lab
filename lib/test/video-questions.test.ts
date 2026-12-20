// Unit videos V2: the pure rules for questions in lib/video-questions.ts
// (docs/unit-videos-design.md), and how a video shows in the gradebook.
import test from "node:test";
import assert from "node:assert/strict";
import { cellText, countedGrade, videoFinished, type GradeCell } from "@/lib/grades";
import {
  byTime,
  choicesForTry,
  clampAt,
  defaultRewatchFrom,
  gradedText,
  questionCrossed,
  questionEarned,
  questionInTheWay,
  questionProblem,
  questionResultText,
  questionsLabel,
  rewatchLabel,
  scoreText,
  toStudentQuestions,
  triesFromValue,
  triesLabel,
  triesLeftText,
  triesValue,
  type StudentQuestion,
} from "@/lib/video-questions";
import { videoSettingsNotDefault, videoSettingsSummary } from "@/lib/videos";

const q = (over: Partial<StudentQuestion> = {}): StudentQuestion => ({
  id: "q1",
  at: 60,
  kind: "choice",
  graded: true,
  points: 2,
  prompt: "Which?",
  promptHtml: null,
  rewatchFrom: 0,
  choices: [
    { id: "a", body: "A" },
    { id: "b", body: "B" },
    { id: "c", body: "C" },
    { id: "d", body: "D" },
  ],
  triesAllowed: 2,
  tries: [],
  done: false,
  feedback: null,
  feedbackHtml: null,
  rightChoiceId: null,
  asksUnit: false,
  rightNumber: null,
  ...over,
});
const tryOf = (n: number, correct: boolean) => ({ try: n, choiceId: "a", text: null, unit: null, offPart: null, correct, at: "2026-12-17T10:00:00Z" });

test("rewatch starts at the previous question, or the start of the part students watch", () => {
  const qs = [
    { id: "a", at: 30 },
    { id: "b", at: 90 },
    { id: "c", at: 245 },
  ];
  assert.equal(defaultRewatchFrom(qs, "a", 5), 5);
  assert.equal(defaultRewatchFrom(qs, "c", 5), 90);
  assert.equal(defaultRewatchFrom(qs, "missing", 5), 5);
  assert.equal(rewatchLabel(190, 245), "Rewatch 3:10–4:05");
});

test("the player stops at the first unanswered question it crosses, and a seek can't jump over one", () => {
  const qs = [
    { at: 60, done: true },
    { at: 120, done: false },
    { at: 200, done: false },
  ];
  assert.equal(questionCrossed(qs, 50, 70), null, "an answered question doesn't stop it");
  assert.equal(questionCrossed(qs, 110, 121)?.at, 120);
  assert.equal(questionCrossed(qs, 119.99, 120)?.at, 120, "landing exactly on it counts");
  assert.equal(questionCrossed(qs, null, 120.3)?.at, 120, "a fresh start right at it");
  assert.equal(questionCrossed(qs, null, 125), null);
  assert.equal(questionInTheWay(qs, 10, 250)?.at, 120);
  assert.equal(questionInTheWay(qs, 250, 10), null, "going back is never stopped");
  assert.equal(questionInTheWay(qs, 10, 120), null, "seeking to the question itself is fine");
  assert.deepEqual(
    byTime([{ at: 3 }, { at: 1 }, { at: 2 }]).map((x) => x.at),
    [1, 2, 3],
  );
});

test("a question's time is kept inside the trimmed part, in whole seconds", () => {
  assert.equal(clampAt(5, { start: 10, end: 100 }), 10);
  assert.equal(clampAt(150, { start: 10, end: 100 }), 100);
  assert.equal(clampAt(42.6, { start: 0, end: null }), 43);
});

test("choices shuffle on a later try, the same way each time, never in the first try's order", () => {
  const choices = q().choices;
  assert.deepEqual(choicesForTry(choices, "q1", 1), choices);
  for (const id of ["q1", "q2", "abc", "zzz"]) {
    const two = choicesForTry(choices, id, 2);
    assert.deepEqual(two, choicesForTry(choices, id, 2));
    assert.notDeepEqual(two.map((c) => c.id), choices.map((c) => c.id));
    assert.deepEqual([...two].map((c) => c.id).sort(), ["a", "b", "c", "d"]);
  }
});

test("points earned: full, half or none for a later right answer; reflections and ungraded earn nothing", () => {
  const first = q({ tries: [tryOf(1, true)], done: true });
  const second = q({ tries: [tryOf(1, false), tryOf(2, true)], done: true });
  const never = q({ tries: [tryOf(1, false), tryOf(2, false)], done: true });
  assert.equal(questionEarned(first, "none"), 2);
  assert.equal(questionEarned(second, "full"), 2);
  assert.equal(questionEarned(second, "half"), 1);
  assert.equal(questionEarned(second, "none"), 0);
  assert.equal(questionEarned(never, "full"), 0);
  assert.equal(questionEarned(q({ graded: false, tries: [tryOf(1, true)] }), "full"), 0);
  assert.equal(questionEarned(q({ kind: "reflection", tries: [tryOf(1, true)] }), "full"), 0);
  assert.equal(questionResultText(first), "Right on the first try");
  assert.equal(questionResultText(second), "Right on try 2");
  assert.equal(questionResultText(never), "Not right");
  assert.equal(questionResultText(q()), "Not answered yet");
  assert.equal(questionResultText(q({ kind: "reflection", tries: [{ ...tryOf(1, true), correct: null }] })), "Answered");
});

test("tries left, tries settings and labels", () => {
  assert.equal(triesLeftText(q()), "2 tries left");
  assert.equal(triesLeftText(q({ tries: [tryOf(1, false)] })), "1 try left");
  assert.equal(triesLeftText(q({ tries: [tryOf(1, false), tryOf(2, false)] })), "No tries left");
  assert.equal(triesLeftText(q({ triesAllowed: null })), null);
  assert.equal(triesValue(null), "unlimited");
  assert.equal(triesFromValue("unlimited"), null);
  assert.equal(triesFromValue(triesValue(3)), 3);
  assert.equal(triesLabel(1), "1 try");
  assert.equal(triesLabel(null), "Unlimited tries");
  assert.equal(questionsLabel(0, 0), null);
  assert.equal(questionsLabel(1, 0), "1 question");
  assert.equal(questionsLabel(4, 3), "4 questions · 3 points");
  assert.equal(scoreText(2.5, 3), "2.5 of 3 points");
  assert.equal(scoreText(0, 0), "Not graded");
});

test("the Settings tab says plainly whether the video counts", () => {
  assert.match(gradedText(0, 0, "youtube"), /no questions yet/);
  assert.match(gradedText(0, 2, "youtube"), /none of its questions are graded/);
  assert.match(gradedText(1, 2, "youtube"), /^Counts toward the grade: points from 1 graded question\./);
  assert.match(gradedText(1, 2, "drive"), /Google Drive/);
});

test("the question editor's checks are plain sentences", () => {
  const ok = { kind: "choice" as const, prompt: "Which?", choices: ["A", "B"], correctIndex: 0, points: 1 };
  assert.equal(questionProblem(ok), null);
  assert.equal(questionProblem({ ...ok, prompt: " " }), "Write the question.");
  assert.equal(questionProblem({ ...ok, choices: ["A"] }), "Add at least 2 choices.");
  assert.equal(questionProblem({ ...ok, choices: ["A", ""] }), "Fill in every choice, or remove the empty one.");
  assert.equal(questionProblem({ ...ok, correctIndex: null }), "Choose the right answer.");
  assert.equal(questionProblem({ ...ok, correctIndex: 5 }), "Choose the right answer.");
  assert.equal(questionProblem({ ...ok, points: 0 }), "Points are more than 0, up to 100.");
  assert.equal(questionProblem({ ...ok, points: 101 }), "Points are more than 0, up to 100.");
  assert.equal(questionProblem({ kind: "reflection", prompt: "Why?", choices: [], correctIndex: null, points: 0 }), null);
});

test("the server's JSON is read defensively: no key fields unless sent", () => {
  const read = toStudentQuestions({
    finished: false,
    earned: "1.5",
    possible: 3,
    done: 1,
    total: 2,
    laterTryCredit: "something else",
    questions: [{ id: "q1", at: "60", kind: "choice", graded: true, points: 2, prompt: "Which?", choices: [{ id: "a", body: "A" }], tries: [], done: false }],
  });
  assert.equal(read.earned, 1.5);
  assert.equal(read.laterTryCredit, "full");
  assert.equal(read.showAnswerAfter, true);
  assert.equal(read.questions[0].at, 60);
  assert.equal(read.questions[0].rightChoiceId, null);
  assert.equal(read.questions[0].triesAllowed, null);
});

test("try settings away from the class defaults are tagged; the summary says when it counts", () => {
  const base = { skipMode: "watched" as const, maxSpeed: 2, captionsOn: true };
  assert.equal(videoSettingsNotDefault({ ...base, triesPerQuestion: 2, laterTryCredit: "full", showAnswerAfter: true, rewatchWithAnswers: true }).size, 0);
  const changed = videoSettingsNotDefault({ ...base, triesPerQuestion: null, laterTryCredit: "half", showAnswerAfter: false, rewatchWithAnswers: true });
  assert.deepEqual([...changed].sort(), ["laterTryCredit", "showAnswerAfter", "triesPerQuestion"]);
  assert.match(videoSettingsSummary({ ...base, graded: true }), /^Counts toward the grade/);
  assert.doesNotMatch(videoSettingsSummary(base), /Counts toward the grade/);
});

test("gradebook: a video cell reads like a lab's: score before due, the grade after; finished counts", () => {
  const cell = (over: Partial<GradeCell>): GradeCell => ({
    kind: "video",
    assignmentId: "va",
    periodId: "p",
    reviewId: null,
    reportAttemptId: null,
    mode: "graded",
    status: "in_progress",
    gradePct: null,
    currentPct: 0,
    latePct: null,
    skillsProficient: 0,
    skillsTotal: 0,
    opensAt: "2026-12-01T00:00:00Z",
    ...over,
  });
  assert.equal(cellText(cell({})).main, "In progress");
  assert.equal(cellText(cell({ status: "handed_in", currentPct: 75, finished: true })).main, "75%");
  assert.equal(countedGrade(cell({ status: "handed_in", currentPct: 75 })), null, "not due yet: doesn't count");
  assert.equal(cellText(cell({ status: "graded", gradePct: 50 })).main, "50%");
  assert.equal(countedGrade(cell({ status: "missing", gradePct: null })), 0);
  assert.deepEqual(cellText(cell({ status: "late", gradePct: 0, latePct: 100 })), { main: "Late: 100%", late: null });
  assert.equal(videoFinished(cell({ finished: true })), true);
  assert.equal(videoFinished(cell({ finished: false })), false);
  assert.equal(videoFinished(null), false);
});
