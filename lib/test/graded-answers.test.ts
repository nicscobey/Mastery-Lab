import assert from "node:assert/strict";
import test from "node:test";
import { askedRubric, countWords, gradedSummary, previewRubric, isGraded, readGiven, readGradedSpec, shortAnswers, wordLine, wordsAsked } from "../graded-answers";
import { answerLetters } from "../print";
import { cellText, testSubmitted, type GradeCell } from "../grades";
import { gradeKey, gradingCards, isEmpty, leftOverall, leftText, type GradingPaper, type GradingQuestion } from "../test-grading";

test("the editor's settings: read, cleaned, or what to fix", () => {
  const read = (type: "written" | "paper", v: object) => readGradedSpec(type, JSON.stringify(v));
  assert.deepEqual(read("written", { min: 40, max: null, spell: true, looking: "  ions " }), { min: 40, max: null, spell: true, looking: "ions" });
  assert.match(read("written", { min: 40, max: 20, spell: true }) as string, /can't be more than/);
  assert.match(read("written", { min: 1.5, max: null }) as string, /whole number/);
  assert.match(read("written", { min: 5000, max: null }) as string, /1 to 2,000/);
  assert.deepEqual(read("paper", { how: "paper", file_types: ["pdf"], looking: "" }), { how: "paper", looking: null });
  assert.match(read("paper", { how: "file", file_types: [] }) as string, /at least one kind/);
  assert.equal(readGradedSpec("written", "not json"), "Reload the page and try again.");
  assert.ok(isGraded("written") && isGraded("paper") && !isGraded("blanks"));
});

test("words are counted the way a student counts them", () => {
  assert.equal(countWords("  The Na+ ion - it's   2 nm. "), 6);
  assert.equal(countWords(""), 0);
  const ask = { min: 5, max: 10, spell: true };
  assert.deepEqual(wordLine(0, ask), { text: "0 words. Write at least 5.", off: false });
  assert.deepEqual(wordLine(1, ask), { text: "1 word. Write at least 5.", off: true });
  assert.deepEqual(wordLine(7, ask), { text: "7 words.", off: false });
  assert.deepEqual(wordLine(11, ask), { text: "11 words. Write 10 or fewer.", off: true });
  assert.equal(wordsAsked(ask), "5 to 10 words");
  assert.equal(wordsAsked({ min: 1, max: null, spell: false }), "At least 1 word");
  assert.equal(gradedSummary("written", {}), "Any length");
  assert.equal(shortAnswers([{ number: 3, words: 2, min: 5 }, { number: 4, words: 0, min: 5 }]), "Question 3 is short: 2 of at least 5 words.");
  assert.equal(shortAnswers([{ number: 3, words: 2, min: 5 }, { number: 4, words: 1, min: 5 }]), "Questions 3 and 4 are shorter than asked.");
  assert.equal(shortAnswers([{ number: 3, words: 9, min: null }]), null);
});

test("what a student gives: no links, pictures or scripts; nothing typed is nothing", () => {
  const g = readGiven({ html: '<p>See <a href="https://x.test">this</a> <strong>now</strong><script>x()</script></p>' }) as { text: string; html: string };
  assert.doesNotMatch(g.html, /<a|<script/);
  assert.match(g.html, /<strong>now/);
  assert.equal(readGiven({ html: "<p> </p>" }), null);
  assert.deepEqual(readGiven({ done: true, extra: 1 }), { done: true });
  assert.equal(readGiven(null), null);
});

const question = (id: string, over: Partial<GradingQuestion> = {}): GradingQuestion => ({
  id,
  number: 1,
  type: "written",
  ask: { min: null, max: null, spell: true },
  looking: null,
  rubric: null,
  prompt: "?",
  promptHtml: null,
  pictures: {},
  passage: null,
  ...over,
});

test("what waits: typed answers and paper, not empty ones, graded ones, or a paper with its own score", () => {
  const typed = question("a");
  const paper = question("b", { type: "paper", ask: { how: "paper" } });
  const text = { text: "x", html: null };
  assert.equal(isEmpty(typed, null), true);
  assert.equal(isEmpty(paper, null), false, "the page may still be handed in");
  const sheet = (attemptId: string, given: typeof text | null, settled = false): GradingPaper => ({
    attemptId,
    studentId: attemptId,
    name: attemptId,
    attempt: null,
    settled,
    settledBy: null,
    pages: [],
    answers: [typed, paper].map((q, i) => ({ questionId: q.id, position: i + 1, max: 2, given: i === 0 ? given : null, points: null, by: null, comment: "", rows: [], rowComments: [], own: null })),
  });
  const papers = [sheet("s1", text), sheet("s2", null), sheet("s3", text, true)];
  const waiting = (grades = {}) => gradingCards([typed, paper], papers, grades).filter((c) => c.waiting).map((c) => gradeKey(c.paper.attemptId, c.question.id));
  assert.deepEqual(waiting(), ["s1.a", "s1.b", "s2.b"]);
  assert.deepEqual(waiting({ "s1.a": { points: 0, comment: "" } }), ["s1.b", "s2.b"], "0 points is a grade");
  assert.equal(leftText(2), "2 to grade");
  assert.equal(leftOverall(1), "1 answer left to grade");
  assert.equal(leftOverall(0), "All graded");
});

test("Grades and the print key", () => {
  const cell = (status: GradeCell["status"]) => ({ kind: "test", status, currentPct: 0, gradePct: null, mode: "graded" }) as GradeCell;
  assert.deepEqual(cellText(cell("score_pending")), { main: "To grade", late: null });
  assert.deepEqual(cellText(cell("late_score_pending")), { main: "To grade · late", late: null });
  assert.equal(testSubmitted(cell("score_pending")), true);
  assert.deepEqual(answerLetters([{ questionId: "q", prompt: "?", points: 1, choices: [], correct: null, explanation: null, graded: { type: "written", minWords: null, looking: null } }]), ["You grade it"]);
});

test("a question's rubric: kept with its settings, shown to students only when the teacher says", () => {
  const rubric = { name: "Explain", scoring: "points", order: "high", range: false, rows: [{ title: "Claim", desc: "", kind: "points", points: 4, levels: [] }] };
  const read = (r: object) => readGradedSpec("written", JSON.stringify({ min: null, max: null, spell: true, looking: "", rubric: r }));
  const shown = read({ rubric, from: null, before: true });
  assert.ok(typeof shown !== "string");
  assert.equal(previewRubric(shown).rubric!.name, "Explain");
  assert.equal(askedRubric({ min: null, ...previewRubric(shown) })!.rows[0].points, 4);
  const hidden = read({ rubric, from: null, before: false });
  assert.deepEqual(previewRubric(hidden), {});
  assert.equal(read({ rubric: { ...rubric, scoring: "feedback" } }), "A question's rubric needs a row with points.");
});
