// After a score (docs/after-score-design.md): the words and small sums; the
// database decides every point (supabase/tests/after-a-score.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  daysText, isDays, isShare, lastRight, leftText, nextSkill, parseMissed, pointsWord, practicedText, pts, questionNumbers, rightsLeft, shareExample, shareText, skillsToGo, stillWorth, toDays, toShare,
} from "../after-score";
import { settingsFromDefaults } from "../assessment-page";
import { cleanAssessmentSettings } from "../clean-settings";

test("settings: No to start, half and a week; anything else is refused", () => {
  assert.equal(toShare(undefined), 0);
  assert.equal(toDays(undefined), 7);
  assert.equal(toDays(null), null, "no limit");
  assert.ok(isShare(25) && !isShare(60) && !isShare("50"));
  assert.ok(isDays(null) && !isDays(5));
  assert.equal(shareText(0), "No points back");
  assert.equal(shareText(50), "Half of what each skill cost");
  assert.equal(daysText(14), "2 weeks after scores are out");
  assert.equal(daysText(null), "No limit");
  assert.match(shareExample(25), /lost 5 points on a skill gets 1\.25 back/);
  assert.deepEqual(cleanAssessmentSettings({ practice_missed: true, points_back: 50, points_back_days: null }).clean, { practice_missed: true, points_back: 50, points_back_days: null });
  for (const bad of [{ practice_missed: "yes" }, { points_back: 60 }, { points_back_days: 5 }]) assert.ok(cleanAssessmentSettings(bad).error);
  // Course defaults saved before this existed.
  const old = settingsFromDefaults({
    category_id: null, time_limit_minutes: 30, shuffle_questions: true, shuffle_choices: true, reference_sheet_ids: [],
    results_release: "after_close", show_answers: false, attempt_counts: "highest",
  });
  assert.deepEqual([old.practiceMissed, old.pointsBack, old.pointsBackDays], [false, 0, 7]);
});

test("points and question numbers in words", () => {
  assert.equal(pts(4.5), "4.5");
  assert.equal(pts(0.1 + 0.2), "0.3");
  assert.equal(pointsWord(1), "1 point");
  assert.equal(pointsWord(2.25), "2.25 points");
  assert.equal(questionNumbers([9]), "Question 9");
  assert.equal(questionNumbers([7, 12]), "Questions 7 and 12");
  assert.equal(questionNumbers([1, 4, 9]), "Questions 1, 4 and 9");
  assert.equal(practicedText(1), "You practiced the skill you missed");
  assert.equal(practicedText(2), "You practiced both skills");
  assert.equal(practicedText(3), "You practiced all 3 skills");
});

test("a skill is done at 4 of the last 5, newest first", () => {
  assert.equal(rightsLeft([]), 4);
  assert.equal(rightsLeft([true, true, true]), 1);
  assert.equal(rightsLeft([true, true, true, true]), 0);
  assert.equal(rightsLeft([true, true, true, false]), 1, "4 of the last 5");
  assert.equal(rightsLeft([false, true, true, true]), 1, "the miss may stay among the five");
  assert.equal(rightsLeft([false, false, true, true]), 3 + 1);
  assert.equal(leftText({ finished: false, marks: [true, true] }), "2 more right");
  assert.equal(leftText({ finished: true, marks: [false] }), "Done", "once finished, it stays finished");
  assert.equal(lastRight([true, false, true]), "2 of 3 right");
  assert.equal(lastRight([true, true, true, true, false, false]), "4 of the last 5 right");
});

test("skills take turns, leaving out finished ones and those with too few questions", () => {
  const skills = [
    { id: "a", ready: true, finished: false },
    { id: "b", ready: false, finished: false },
    { id: "c", ready: true, finished: false },
    { id: "d", ready: true, finished: true },
  ];
  assert.equal(nextSkill(skills, null)?.id, "a");
  assert.equal(nextSkill(skills, "a")?.id, "c");
  assert.equal(nextSkill(skills, "c")?.id, "a");
  assert.equal(nextSkill(skills.slice(3), "d"), null, "all finished");
  assert.equal(nextSkill(skills.slice(3), "d", true)?.id, "d", "practicing again");
  assert.equal(nextSkill(skills, "c", true)?.id, "d");
  assert.equal(nextSkill([skills[0]], "a")?.id, "a", "the only one left comes again");
});

test("what the database says is read safely", () => {
  assert.equal(parseMissed(null), null);
  assert.equal(parseMissed({}), null);
  const w = parseMissed({
    practice: true, share: 50, open: true, until: null, back: "1.5", points_earned: "9", points_possible: 10, score_percent: 90, other_lost: 0,
    skills: [
      { id: "a", title: "A", lost: "3", possible: 4, missed: 1, questions: 2, positions: [2], ready: true, marks: [true], started: true, finished: true, worth: "1.5", earned: true },
      { id: "b", title: "B", lost: 2, possible: 4, missed: 1, questions: 2, positions: null, ready: true, marks: [], worth: 1 },
      { id: "c", title: "C", lost: 2, possible: 4, missed: 1, questions: 2, positions: null, ready: false, marks: [], worth: 1 },
    ],
    clean: ["D"],
  })!;
  assert.equal(w.back, 1.5);
  assert.deepEqual(skillsToGo(w.skills).map((s) => s.id), ["b"]);
  assert.equal(stillWorth(w.skills), 1, "only what can still be earned");
});
