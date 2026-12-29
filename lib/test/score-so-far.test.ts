import assert from "node:assert/strict";
import { test } from "node:test";
import { itemGrade, itemWords, type ClassGradeItem } from "../class-grade";
import { answersToGrade, finishedText, lateAside, lateLine, toFinished, partsText, scoreNewsLine, scoreNewsTitle, seeSoFarText, settingText, soFarLines, soFarNext, soFarPoints, soFarTitle, toScoreParts, toSoFar, toWaiting } from "../score-so-far";
import { releaseConfirmText } from "../test-rules";
import { handGradedOf, releaseSentence } from "../test-sitting";

const RAW = {
  kind: "test", earned: 36, possible: 40, scored: 18, waiting: 2, waiting_points: 10, waiting_numbers: [19, 20],
  attempt_number: 1, attempt_counts: "highest", attempts: 1, teacher: "Ms. Rivera", counts: true, late: false,
};
const soFar = (over: Partial<typeof RAW> | { teacher: null } = {}) => toSoFar({ ...RAW, ...over })!;

test("nothing to show: nothing sent, all graded by hand, or nothing left", () => {
  for (const raw of [null, undefined, "x", {}, { ...RAW, scored: 0 }, { ...RAW, waiting: 0 }]) assert.equal(toSoFar(raw), null);
});

test("points out of the questions scored so far, never a percent", () => {
  assert.equal(soFarPoints(soFar()), "36 of 40 points");
  assert.equal(soFarPoints(soFar({ earned: 0.5, possible: 1 })), "0.5 of 1 point");
  assert.deepEqual(soFarLines(soFar()), { scored: ["18 questions scored:", "36 of 40 points"], waiting: ["2 questions still being graded (19 and 20):", "10 points"] });
  assert.deepEqual(soFarLines(soFar({ scored: 1, waiting: 1, waiting_points: 1, waiting_numbers: [3] })), { scored: ["1 question scored:", "36 of 40 points"], waiting: ["1 question still being graded (3):", "1 point"] });
  // Too many numbers to read: just how many.
  assert.equal(soFarLines(soFar({ waiting: 9, waiting_numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9] })).waiting[0], "9 questions still being graded:");
  assert.doesNotMatch(JSON.stringify([soFarLines(soFar()), soFarNext(soFar()), soFarTitle(soFar())]), /%/);
});

test("what happens next", () => {
  const rest = "This isn’t your final score. Ms. Rivera is grading the rest";
  assert.equal(soFarNext(soFar()), `${rest}, and the test counts in your class grade after that.`);
  assert.equal(soFarNext(soFar({ counts: false })), `${rest}.`);
  assert.equal(soFarNext(soFar({ attempts: 2 })), `${rest}, and then the higher of the two scores counts.`);
  assert.equal(soFarNext(soFar({ attempts: 3 })), `${rest}, and then the highest score counts.`);
  assert.equal(soFarNext(soFar({ attempts: 2, attempt_counts: "average" })), `${rest}, and then the average of your attempts counts.`);
  assert.equal(soFarNext(soFar({ attempts: 2, attempt_counts: "latest" })), `${rest}, and the test counts in your class grade after that.`);
  assert.equal(soFarNext(soFar({ late: true, counts: false })), `${rest}. It was handed in late, so points may come off the final score.`);
  assert.equal(soFarNext(soFar({ kind: "quiz" }), "Kim’s"), "This isn’t Kim’s final score. Ms. Rivera is grading the rest, and the quiz counts in Kim’s class grade after that.");
  assert.match(soFarNext(soFar({ teacher: null })), /The teacher is grading the rest/);
  assert.equal(soFarTitle(soFar()), "Your score so far");
  assert.equal(soFarTitle(soFar(), "Kim’s"), "Kim’s score so far");
  assert.equal(soFarTitle(soFar({ attempts: 2, attempt_number: 2 })), "Attempt 2 so far");
});

test("Grades: being graded, and never in the grade", () => {
  const item: ClassGradeItem = {
    kind: "test", itemId: "t", activityId: "a", periodId: "p", categoryId: null, title: "Unit 3 Test", testKind: "test", labId: null, graded: true, points: 50,
    opensAt: "2027-01-12T18:00:00Z", dueAt: null, status: "score_hidden", gradePct: null, scorePct: null, earned: null, possible: null, lateDeduction: 0, released: false, soFar: soFar(), term: null, part: null,
  };
  assert.equal(itemGrade(item), null);
  assert.deepEqual(itemWords(item), { main: "Being graded", note: "2 questions still being graded", tone: "waiting" });
  assert.equal(itemWords({ ...item, soFar: null }).note, "Your teacher hasn’t shared this score yet");
});

test("the final score's two parts", () => {
  const parts = toScoreParts({ earned: 36, possible: 40, hand: 2, hand_earned: 9, hand_possible: 10, teacher: "Ms. Rivera" })!;
  assert.equal(partsText(parts), "36 of 40 on the questions scored right away, and 9 of 10 on the 2 Ms. Rivera graded.");
  assert.match(partsText({ ...parts, hand: 1 }), /on the one Ms\. Rivera graded\.$/);
  assert.equal(toScoreParts(null), null);
});

test("news says a score is there, never what it is", () => {
  const n = { teacher: "Ms. Rivera", hasNote: false, feedback: false, part: null, title: "Unit 3 Test" } as const;
  assert.equal(scoreNewsLine(n), "Your score is ready");
  assert.equal(scoreNewsLine({ ...n, hasNote: true }), "Your score is ready, and Ms. Rivera left you a note");
  assert.equal(scoreNewsLine({ ...n, part: "so_far" }), "Part of your score is ready. Ms. Rivera is still grading the rest.");
  assert.equal(scoreNewsLine({ ...n, part: "final" }), "Ms. Rivera finished grading. Your final score is ready.");
  // Another attempt could still change it.
  assert.equal(scoreNewsLine({ ...n, part: "graded" }), "Ms. Rivera finished grading. Your score is ready.");
  assert.equal(scoreNewsTitle({ ...n, part: "graded" }), "Your score is ready: Unit 3 Test");
  assert.equal(scoreNewsLine({ ...n, part: "final", hasNote: true }), "Ms. Rivera finished grading and left you a note. Your final score is ready.");
  const now = { ...n, part: "now", fromAttempt: 1, waitingAttempt: 2 } as const;
  assert.equal(scoreNewsLine(now), "Your score now, from attempt 1, is ready. Attempt 2 is still being graded.");
  assert.equal(scoreNewsLine({ ...now, hasNote: true }), "Your score now, from attempt 1, is ready, and Ms. Rivera left you a note. Attempt 2 is still being graded.");
  assert.equal(scoreNewsLine({ ...now, fromAttempt: null, waitingAttempt: 1 }), "Your score now is ready. Attempt 1 is still being graded.");
  assert.equal(scoreNewsTitle(now), "Your score now is ready: Unit 3 Test");
  assert.equal(scoreNewsLine({ ...n, feedback: true }), "Ms. Rivera gave you feedback");
  assert.deepEqual(
    [n, { ...n, part: "so_far" as const }, { ...n, part: "final" as const }, { ...n, part: "final" as const, hasNote: true }, { ...n, feedback: true }].map(scoreNewsTitle),
    ["Your score is ready: Unit 3 Test", "Part of your score is ready: Unit 3 Test", "Your final score is ready: Unit 3 Test", "Ms. Rivera left a note on Unit 3 Test", "Ms. Rivera gave you feedback on Unit 3 Test"],
  );
});

test("finished attempts, while the average waits for a newer one", () => {
  assert.deepEqual(toFinished(undefined), []);
  assert.deepEqual(toFinished([{ attempt_number: 1, points_earned: "17", points_possible: "20", score_percent: "85.00", overridden: false, late_deduction: null }]), [
    { attempt: 1, earned: 17, possible: 20, percent: 85, overridden: false, lateDeduction: 0 },
  ]);
});

test("the teacher's words", () => {
  const [w] = toWaiting([{ assignment_id: "a", student_id: "s", earned: "36", possible: "40", scored: 18, waiting: 2, waiting_points: "10", shown: true, in_class: true }]);
  assert.equal(answersToGrade(w), "2 answers to grade, 10 points");
  assert.equal(answersToGrade({ answers: 1, points: 1 }), "1 answer to grade, 1 point");
  assert.equal(seeSoFarText(0), null);
  assert.match(seeSoFarText(1)!, /^1 student sees a score so far\./);
  assert.match(seeSoFarText(2)!, /^2 students see a score so far\./);
  assert.equal(settingText(2, 18), "You grade 2 of these questions. Until you finish a student’s, they see a score so far for the other 18.");
  assert.equal(settingText(0, 18), null);
  assert.equal(settingText(2, 0), null, "nothing scored by itself: no score so far");
});

test("releasing before the grading is done", () => {
  const ask = (done: number, waiting: number, answers = false, soFar = true) => releaseConfirmText("Period 2", "test", answers, 0, { done, waiting, soFar });
  assert.equal(ask(1, 2), "Release results in Period 2? 1 student sees their final score now. 2 still have answers for you to grade: they see a score so far, and their final score as soon as you finish.");
  assert.equal(ask(3, 1, true), "Release results in Period 2? 3 students see their final score and the answers now. 1 still has answers for you to grade: they see a score so far, and their final score as soon as you finish.");
  assert.equal(ask(0, 2, false, false), "Release results in Period 2? 2 students still have answers for you to grade: they see their score as soon as you finish.");
  assert.equal(ask(3, 0), "Release results in Period 2? Students who have submitted see their scores now.");
  assert.match(releaseConfirmText("Period 2", "test", true, 1, { done: 1, waiting: 2, soFar: true }), /can still take this test\. Release answers anyway\?/);
});

test("the start page", () => {
  assert.deepEqual([handGradedOf(0, 3), handGradedOf(2, 3), handGradedOf(2, 0)], ["none", "some", "all"]);
  assert.equal(releaseSentence("on_submit"), "You'll see your score right after you submit.");
  assert.equal(releaseSentence("on_submit", "some"), "You'll see a score so far right after you submit, and your final score when your teacher has graded the rest.");
  assert.equal(releaseSentence("on_submit", "all"), "You'll see your score when your teacher has graded it.");
  assert.equal(releaseSentence("manual", "some"), "When your teacher releases the scores, you'll see a score so far until they have graded the rest, and then your final score.");
  assert.equal(releaseSentence("after_close", "some"), "You'll see a score so far after the window closes, and your final score when your teacher has graded the rest.");
  assert.equal(releaseSentence("after_close", "all"), "You'll see your score after the window closes and your teacher has graded it.");
  assert.equal(releaseSentence("after_close"), "You'll see your score after the window closes.");
});

test("a score handed in late: what counts is said big, what it was before under it", () => {
  const late = { attempt: 1, earned: 7, possible: 7, percent: 100, overridden: false, lateDeduction: 10 };
  assert.equal(finishedText(late), "6.3 / 7 points · 90%");
  assert.equal(lateLine(late), "Handed in late: 10% off. Before that, it was 7 / 7 points · 100%.");
  assert.equal(lateAside(late), " (100% before 10% off for being late)");
  const onTime = { ...late, lateDeduction: 0 };
  assert.deepEqual([finishedText(onTime), lateLine(onTime), lateAside(onTime)], ["7 / 7 points · 100%", null, ""]);
  assert.equal(finishedText({ ...onTime, percent: 88, overridden: true }), "88% (set by your teacher)");
});
