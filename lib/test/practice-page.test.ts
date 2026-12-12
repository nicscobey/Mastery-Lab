// The practice page's rules (lib/practice-page.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  addQuestionsLabel,
  dueStatus,
  lockedNote,
  parsePracticeTab,
  practiceAssignSummary,
  practiceDatesProblem,
  practiceGraded,
  practiceSettingsSummary,
  practiceStatusTag,
  practiceTabLabel,
  practiceTabOrder,
  progressBar,
  questionsNeeded,
  readinessText,
  skillBlockers,
  skillsStatus,
} from "../practice-page";

const NOW = Date.parse("2026-12-14T16:00:00Z");
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const skill = (title: string, activeQuestions: number, archived = false) => ({ id: title, title, activeQuestions, archived });

test("tabs: Skills for a draft, Periods & progress first once assigned; ?tab= wins when valid", () => {
  assert.equal(parsePracticeTab(undefined), "skills");
  assert.equal(parsePracticeTab(undefined, true), "periods");
  assert.equal(parsePracticeTab("settings", true), "settings");
  assert.equal(parsePracticeTab("questions"), "skills");
  assert.deepEqual(practiceTabOrder(false), ["skills", "settings", "periods"]);
  assert.deepEqual(practiceTabOrder(true), ["periods", "skills", "settings"]);
  assert.equal(practiceTabLabel("periods", false), "Periods & dates");
  assert.equal(practiceTabLabel("periods", true), "Periods & progress");
  assert.equal(practiceStatusTag(0), "Draft");
  assert.equal(practiceStatusTag(1), "Assigned · 1 period");
  assert.equal(practiceStatusTag(4), "Assigned · 4 periods");
});

test("skills: 10 active questions each; the amber line and the button say how many are missing", () => {
  assert.equal(questionsNeeded(skill("A", 7)), 3);
  assert.equal(questionsNeeded(skill("A", 12)), 0);
  assert.equal(readinessText(skill("A", 7)), "7 of 10 questions needed");
  assert.equal(readinessText(skill("A", 10)), null);
  assert.equal(readinessText(skill("A", 10, true)), "Archived: unarchive it or remove it");
  assert.equal(addQuestionsLabel(3), "+ Add 3 questions");
  assert.equal(addQuestionsLabel(1), "+ Add 1 question");
});

test("blockers: no skills, a skill short of questions, an archived skill", () => {
  assert.deepEqual(skillBlockers([]), ["Add at least one skill before you can assign this practice."]);
  assert.deepEqual(skillBlockers([skill("Moles", 10), skill("Limiting reactant", 7), skill("Old", 12, true)]), [
    "Limiting reactant needs 3 more questions before you can assign this practice.",
    "Old is archived. Unarchive it or remove it before you can assign this practice.",
  ]);
  assert.deepEqual(skillBlockers([skill("A", 9)]), ["A needs 1 more question before you can assign this practice."]);
  assert.deepEqual(skillBlockers([skill("A", 10)]), []);
});

test("the Skills tab's status line", () => {
  assert.deepEqual(skillsStatus([]), { tone: "todo", text: "No skills yet" });
  assert.deepEqual(skillsStatus([skill("A", 10)]), { tone: "done", text: "1 skill" });
  assert.deepEqual(skillsStatus([skill("A", 10), skill("B", 3), skill("C", 4), skill("D", 11)]), { tone: "warn", text: "4 skills · 2 need questions" });
  assert.deepEqual(skillsStatus([skill("A", 10), skill("B", 3)]), { tone: "warn", text: "2 skills · 1 needs questions" });
});

test("graded unless Not graded; the Settings tab's status line", () => {
  assert.equal(practiceGraded(null, false), true, "no categories yet: it counts in Grades");
  assert.equal(practiceGraded(null, true), false, "Not graded");
  assert.equal(practiceGraded("cat", true), true);
  assert.equal(practiceSettingsSummary("Practice", true, "basic"), "Practice · Calculator: Basic");
  assert.equal(practiceSettingsSummary(null, true, "off"), "Not graded · No calculator");
  assert.equal(practiceSettingsSummary(null, false, "scientific"), "Counts in Grades · Calculator: Scientific");
});

test("dates: Due is required only when graded; the usual order checks", () => {
  const row = (opensAt: string | null, dueAt: string | null, locksAt: string | null = null) => ({ opensAt, dueAt, locksAt });
  assert.equal(practiceDatesProblem(row(null, null), NOW, true), "Graded practice needs a due time.");
  assert.equal(practiceDatesProblem(row(null, null), NOW, false), null);
  assert.equal(practiceDatesProblem(row(null, null, at(5)), NOW, false), "Set a due time before the grade can lock.");
  assert.equal(practiceDatesProblem(row(null, at(-1)), NOW, true), "The due time has passed.");
  assert.equal(practiceDatesProblem(row(at(5), at(2)), NOW, true), "It must be due after it opens.");
  assert.equal(practiceDatesProblem(row(null, at(5), at(4)), NOW, true), "The grade can't lock before it's due.");
  assert.equal(practiceDatesProblem(row(null, at(5), at(5)), NOW, true), null);
  assert.equal(practiceDatesProblem(row(at(1), at(5), at(48)), NOW, true), null);
});

test("the footer's summary", () => {
  const zone = "America/Los_Angeles";
  assert.equal(practiceAssignSummary([], null, zone), "Choose at least one period.");
  assert.equal(practiceAssignSummary([{ label: "P1", dueAt: null }], null, zone), "No due time: open for P1 until you archive it.");
  const due = "2026-12-17T16:05:00Z";
  assert.equal(
    practiceAssignSummary([{ label: "P1", dueAt: due }, { label: "P2", dueAt: due }], "next_class", zone),
    "Due at the start of class on Thu, Dec 17 for all 2 periods.",
  );
  assert.equal(
    practiceAssignSummary([{ label: "P1", dueAt: due }, { label: "P2", dueAt: "2026-12-18T16:05:00Z" }], "next_class", zone),
    "Due at the start of class on 2 different days (each period's own class) for all 2 periods.",
  );
  assert.equal(practiceAssignSummary([{ label: "P1", dueAt: due }, { label: "P2", dueAt: null }], null, zone), "Due on Thu, Dec 17 for 1 of 2 periods; the others have no due time.");
});

test("after assigning: the progress bar and the due line", () => {
  assert.deepEqual(progressBar({ proficient: 12, developing: 9, notStarted: 4 }), { proficient: 48, developing: 36, text: "12 proficient · 9 developing · 4 not started" });
  assert.deepEqual(progressBar({ proficient: 0, developing: 0, notStarted: 0 }), { proficient: 0, developing: 0, text: "No students yet" });
  const zone = "America/Los_Angeles";
  assert.equal(dueStatus(null, null, NOW, zone), "No due time");
  assert.equal(dueStatus(at(48), null, NOW, zone), "Due Wed, Dec 16");
  assert.equal(dueStatus(at(-24), at(24), NOW, zone), "Was due Sun, Dec 13 · Grade locks Tue, Dec 15");
  assert.equal(dueStatus(at(-48), at(-24), NOW, zone), "Was due Sat, Dec 12 · Grade locked Sun, Dec 13");
});

test("what a student sees once their grade locks; no word starting with master", () => {
  const zone = "America/Los_Angeles";
  const locked = "2026-12-18T20:00:00Z";
  assert.equal(lockedNote(85, locked, "practice", zone), "Your grade is locked at 85% (Dec 18). You can keep practicing; it won't change your grade.");
  assert.equal(lockedNote(84.6, locked, "closed", zone), "This practice closed on Dec 18. Your grade is 85%.");
  assert.equal(lockedNote(null, locked, "closed", zone), "This practice closed on Dec 18.");
  for (const text of [lockedNote(85, locked, "practice", zone), progressBar({ proficient: 1, developing: 1, notStarted: 1 }).text]) {
    assert.ok(!/master/i.test(text));
  }
});
