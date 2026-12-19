import assert from "node:assert/strict";
import test from "node:test";
import { missionSteps, missionTitle, reactionLine, resultsLine, startLine, statusWords, stepsText, type QuestSkill } from "../quest";

const R = true;
const W = false;
const skill = (over: Partial<QuestSkill>): QuestSkill => ({ id: "s", title: "Molar mass", status: "developing", marks: [], ...over });

test("the mission's steps follow the rule: 10 questions, 9 of the last 10, 4 of the last 5, Proficient", () => {
  assert.deepEqual(
    missionSteps([]).map((s) => [s.label, s.done]),
    [
      ["10 questions", false],
      ["9 of last 10", false],
      ["4 of last 5", false],
      ["Proficient", false],
    ],
  );
  // 4 right in a row: the last 5 is there, the rest isn't.
  assert.deepEqual(missionSteps([R, R, R, R]).map((s) => s.done), [false, false, true, false]);
  // 10 answers, 8 right, the newest 5 all right: two steps short of nothing but 9 of 10.
  assert.deepEqual(missionSteps([R, R, R, R, R, W, R, R, R, W]).map((s) => s.done), [true, false, true, false]);
  assert.deepEqual(missionSteps([R, R, R, R, R, R, R, R, R, W]).map((s) => s.done), [true, true, true, true]);
  // A wrong answer now: 9 of 10 can still hold while 4 of 5 doesn't.
  assert.deepEqual(missionSteps([W, W, R, R, R, R, R, R, R, R]).map((s) => s.done), [true, false, false, false]);
});

test("the steps in words, for screen readers", () => {
  assert.equal(stepsText(missionSteps([R, R, R, R])), "1 of 4 steps done. Next: 10 questions");
  assert.equal(stepsText(missionSteps(Array(10).fill(R))), "Every step done: Proficient");
});

test("the mission's title: reach Proficient, or keep it sharp", () => {
  assert.equal(missionTitle("Molar mass", false), "Reach Proficient in Molar mass");
  assert.equal(missionTitle("Molar mass", true), "Keep Molar mass sharp");
});

test("each skill's status has a word", () => {
  assert.equal(statusWords(skill({ status: "not_started", marks: [] })), "Not started");
  assert.equal(statusWords(skill({ status: "proficient", marks: [W] })), "Proficient");
  assert.equal(statusWords(skill({ marks: [R, R, R, R, R, R, R, R] })), "Developing · 2 more right");
  // Answers couldn't be read: the word, without a number.
  assert.equal(statusWords(skill({ marks: null })), "Developing");
  // Answered elsewhere in the class but not here yet.
  assert.equal(statusWords(skill({ status: "developing", marks: [] })), "Developing · 10 more right");
});

test("Salty's start line: the closest skill, every skill done, or new skills", () => {
  assert.equal(
    startLine([skill({ title: "Moles", marks: [R] }), skill({ title: "Molar mass", marks: [R, R, R, R, R, R, R, R] })]),
    "You're one good run from Proficient in Molar mass. Let's go!",
  );
  assert.equal(startLine([skill({ status: "proficient" })]), "You're Proficient in every skill here. A run keeps them sharp.");
  assert.equal(startLine([skill({ status: "not_started", marks: [] })]), "New skills today. Take your time and read each question.");
  assert.equal(startLine([skill({ marks: [W, W] })]), "Every right answer moves you closer to Proficient. Let's go!");
  assert.equal(startLine([skill({ marks: null })]), "New skills today. Take your time and read each question.");
});

test("Salty's reactions: reaching Proficient, a comeback, right, and wrong (pointing to the explanation)", () => {
  const base = { isCorrect: true, comeback: false, reached: false, skill: "Molar mass", explanation: true };
  assert.equal(reactionLine({ ...base, reached: true, comeback: true }), "You reached Proficient in Molar mass!");
  assert.equal(reactionLine({ ...base, comeback: true }), "Nice comeback! You missed that one before.");
  assert.equal(reactionLine(base), "That's right. Nice work!");
  assert.equal(reactionLine({ ...base, isCorrect: false }), "Not quite. The explanation below shows the way.");
  assert.equal(reactionLine({ ...base, isCorrect: false, explanation: false }), "Not quite. Look at the right answer, then try the next one.");
});

test("Salty's results line never talks about speed or volume", () => {
  assert.equal(resultsLine({ answered: 8, correct: 6, reached: ["Molar mass"] }), "Molar mass: Proficient! That's a great run.");
  assert.equal(resultsLine({ answered: 0, correct: 0, reached: [] }), "No questions this time. Come back when you're ready.");
  assert.equal(resultsLine({ answered: 5, correct: 5, reached: [] }), "Every answer right. Great run!");
  assert.equal(resultsLine({ answered: 5, correct: 3, reached: [] }), "Good practice. Coming back on another day is how it sticks.");
  for (const line of [resultsLine({ answered: 30, correct: 30, reached: [] }), reactionLine({ ...{ isCorrect: true, comeback: false, reached: false, skill: "x", explanation: false } })]) {
    assert.doesNotMatch(line, /fast|quick|speed|seconds|points|master/i);
  }
});
