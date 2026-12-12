// The assessment page's rules (lib/assessment-page.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  accessCodeProblem,
  alsoChangeText,
  assignBlocker,
  assignLabel,
  assignSummary,
  classMinutes,
  cleanAccessCode,
  datesProblem,
  defaultsBarText,
  differentFromDefaults,
  meetingTimeText,
  newAccessCode,
  parseTab,
  periodDifferences,
  settingsFromDefaults,
  CODE_LOCK_DEFAULT,
  codeLockProblem,
  settingsSummary,
  shortClassWarning,
  statusTag,
  headerPrimary,
  periodStage,
  studentsBar,
  tabLabel,
  tabOrder,
} from "../assessment-page";

const DEFAULTS_RAW = {
  category_id: null,
  time_limit_minutes: 30,
  shuffle_questions: true,
  shuffle_choices: true,
  reference_sheet_ids: ["periodic-table"],
  results_release: "on_submit" as const,
  show_answers: false,
  attempt_counts: "highest" as const,
};
const DEFAULTS = settingsFromDefaults(DEFAULTS_RAW);

test("tabs: ?tab= picks one, anything else is Questions", () => {
  assert.equal(parseTab("settings"), "settings");
  assert.equal(parseTab("periods"), "periods");
  assert.equal(parseTab("grades"), "questions");
  assert.equal(parseTab(["settings"]), "questions");
  assert.equal(parseTab(undefined), "questions");
  assert.equal(parseTab(undefined, true), "periods");
  assert.equal(parseTab("settings", true), "settings");
});

test("course defaults: older saved defaults get the new settings' built-ins", () => {
  assert.equal(DEFAULTS.oneAtATime, false);
  assert.equal(DEFAULTS.allowBack, true);
  assert.equal(DEFAULTS.calculator, "off");
  assert.equal(DEFAULTS.codeLockAfter, null, "Lock after wrong codes: off");
  assert.equal(settingsFromDefaults({ ...DEFAULTS_RAW, code_lock_after: 7 }).codeLockAfter, 7);
});

test("Lock after N wrong codes: 3 to 20", () => {
  assert.equal(CODE_LOCK_DEFAULT, 5);
  for (const ok of ["3", "5", " 20 "]) assert.equal(codeLockProblem(ok), null);
  for (const bad of ["2", "21", "", "4.5", "five", "-3"]) assert.equal(codeLockProblem(bad), "Use 3 to 20.");
});

test("not the default: which settings differ, sheets in any order", () => {
  assert.deepEqual(differentFromDefaults(DEFAULTS, DEFAULTS), []);
  assert.deepEqual(differentFromDefaults({ ...DEFAULTS, timeLimitMinutes: 45, calculator: "basic" }, DEFAULTS), ["timeLimitMinutes", "calculator"]);
  const two = { ...DEFAULTS, sheets: ["solubility", "periodic-table"] };
  assert.deepEqual(differentFromDefaults(two, { ...DEFAULTS, sheets: ["periodic-table", "solubility"] }), []);
  assert.equal(defaultsBarText(0), "Started from your course defaults. Everything here matches them.");
  assert.equal(defaultsBarText(1), "Started from your course defaults. 1 setting here is different from your defaults.");
  assert.equal(defaultsBarText(2), "Started from your course defaults. 2 settings here are different from your defaults.");
});

test("Settings tab status: minutes, the category (or what counts), one attempt", () => {
  assert.equal(settingsSummary(25, "Quizzes", true), "25 min · Quizzes · 1 attempt");
  assert.equal(settingsSummary(25, null, true), "25 min · Not graded · 1 attempt");
  assert.equal(settingsSummary(30, null, false), "30 min · Counts in Grades · 1 attempt");
});

test("a period's own settings: what differs, in words", () => {
  const item = { sheets: ["periodic-table"], calculator: "off" as const, release: "on_submit" as const, showAnswers: false };
  const title = (id: string) => (id === "periodic-table" ? "Periodic table" : "Solubility rules");
  assert.deepEqual(periodDifferences(item, item, title), []);
  assert.deepEqual(
    periodDifferences(item, { sheets: [], calculator: "scientific", release: "manual", showAnswers: true }, title),
    ["No reference sheets", "Calculator: Scientific", "Scores: when you release them", "Answers shown"],
  );
  assert.deepEqual(periodDifferences(item, { ...item, sheets: ["solubility"] }, title), ["Sheets: Solubility rules"]);
  assert.equal(alsoChangeText(["Period 3"]), "Also change Period 3? It hasn't opened.");
  assert.equal(alsoChangeText(["Period 3", "Period 5"]), "Also change Period 3 and Period 5? They haven't opened.");
  assert.equal(alsoChangeText(["P1", "P3", "P5"]), "Also change P1, P3 and P5? They haven't opened.");
});

test("access code: 6 readable characters; typed codes cleaned and checked", () => {
  let i = 0;
  const seq = [0, 0.5, 0.99, 0.1, 0.2, 0.3];
  const code = newAccessCode(() => seq[i++]);
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.doesNotMatch(code, /[01IOL]/);
  for (let n = 0; n < 50; n += 1) assert.match(newAccessCode(), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(cleanAccessCode(" Mo le42 "), "Mole42", "kept as typed, case included");
  assert.equal(accessCodeProblem("mole42"), null);
  assert.equal(accessCodeProblem("MoLe42"), null);
  assert.equal(accessCodeProblem("ab1"), "Use 4 to 12 letters and digits.");
  assert.equal(accessCodeProblem("abcdefghijklm"), "Use 4 to 12 letters and digits.");
  assert.equal(accessCodeProblem("mole-42"), "Use letters and digits only.");
});

test("dates: Due optional (open until closed) and after Opens (blank = now); the lock not before Due; new rows not already due", () => {
  const now = Date.parse("2026-12-10T16:00:00Z");
  const at = (h: number) => new Date(now + h * 3_600_000).toISOString();
  assert.equal(datesProblem({ opensAt: null, dueAt: null, locksAt: null }, now), null);
  assert.equal(datesProblem({ opensAt: at(1), dueAt: null, locksAt: null }, now), null);
  assert.equal(datesProblem({ opensAt: null, dueAt: null, locksAt: at(5) }, now), "Set a due time before the grade can lock.");
  assert.equal(datesProblem({ opensAt: null, dueAt: at(2), locksAt: null }, now), null);
  assert.equal(datesProblem({ opensAt: null, dueAt: at(-1), locksAt: null }, now), "The due time has passed.");
  assert.equal(datesProblem({ opensAt: at(-3), dueAt: at(-1), locksAt: null }, now, { assigned: true }), null);
  assert.equal(datesProblem({ opensAt: at(3), dueAt: at(2), locksAt: null }, now), "It must be due after it opens.");
  assert.equal(datesProblem({ opensAt: at(1), dueAt: at(2), locksAt: at(1.5) }, now), "The grade can't lock before it's due.");
  assert.equal(datesProblem({ opensAt: at(1), dueAt: at(2), locksAt: at(2) }, now), null);
});

test("school times: class length, a short-day warning, the time range in the school's zone", () => {
  assert.equal(classMinutes("2026-12-10T16:05:00Z", "2026-12-10T16:40:00Z"), 35);
  assert.equal(shortClassWarning("Day B - Minimum Day", 35, 45), "Day B - Minimum Day: 35 minutes, shorter than the 45-minute time limit");
  assert.equal(shortClassWarning(null, 35, 45), "35 minutes, shorter than the 45-minute time limit");
  assert.equal(shortClassWarning("Day A", 50, 45), null);
  const la = "America/Los_Angeles";
  assert.equal(meetingTimeText("2026-12-10T16:05:00Z", "2026-12-10T17:00:00Z", la), "8:05–9:00 AM");
  assert.equal(meetingTimeText("2026-12-10T19:30:00Z", "2026-12-10T20:20:00Z", la), "11:30 AM–12:20 PM");
});

test("footer and header words", () => {
  const la = "America/Los_Angeles";
  const rows = [
    { label: "Period 1", dueAt: "2026-12-10T17:00:00Z" },
    { label: "Period 3", dueAt: "2026-12-10T19:00:00Z" },
  ];
  assert.equal(assignSummary(rows, "next_class", la), "In class on Thu, Dec 10 for all 2 periods.");
  assert.equal(assignSummary(rows, null, la), "Due on Thu, Dec 10 for all 2 periods.");
  assert.equal(assignSummary([rows[0]], "on_day", la), "In class on Thu, Dec 10 for Period 1.");
  assert.equal(
    assignSummary([rows[0], { label: "Period 2", dueAt: "2026-12-11T17:00:00Z" }], "next_class", la),
    "In class on 2 different days (each period's own class).",
  );
  assert.equal(assignSummary(rows, "take_home", la), "Take-home, due at the start of next class for all 2 periods.");
  assert.equal(
    assignSummary([{ label: "P1", dueAt: null }, rows[0]], null, la),
    "Due on Thu, Dec 10 for 1 of 2 periods; the other stays open until you close it.",
  );
  assert.equal(assignSummary([{ label: "P1", dueAt: null }], null, la), "No due time: open until you close it, for P1.");
  assert.equal(assignSummary([{ label: "P1", dueAt: null }, { label: "P2", dueAt: null }], null, la), "No due time: open until you close it, for all 2 periods.");
  assert.equal(assignSummary([], null, la), "Choose at least one period.");
  assert.equal(assignLabel(1), "Assign to 1 period");
  assert.equal(assignLabel(4), "Assign to 4 periods");
  assert.equal(statusTag(0), "Draft");
  assert.equal(statusTag(1), "Assigned · 1 period");
  assert.equal(statusTag(4), "Assigned · 4 periods");
});

test("blockers: no questions, a draft question, a random block bigger than its pool", () => {
  assert.equal(assignBlocker([], new Map(), new Set()), "Add at least one question before you can assign it.");
  assert.equal(assignBlocker([{ kind: "question", questionId: "q1" }], new Map(), new Set(["q1"])), "A draft question is on it. Activate it on its skill page, or take it off.");
  assert.equal(assignBlocker([{ kind: "random", objectiveId: "s", count: 3 }], new Map([["s", 2]]), new Set()), "A random block asks for more questions than its skill has.");
  assert.equal(assignBlocker([{ kind: "random", objectiveId: "s", count: 2 }, { kind: "question", questionId: "q1" }], new Map([["s", 2]]), new Set()), null);
});

// After assigning (§6) -------------------------------------------------------------

test("tab order: Questions first for a draft, Periods & results first once assigned", () => {
  assert.deepEqual(tabOrder(false), ["questions", "settings", "periods"]);
  assert.deepEqual(tabOrder(true), ["periods", "questions", "settings"]);
  assert.equal(tabLabel("periods", false), "Periods & dates");
  assert.equal(tabLabel("periods", true), "Periods & results");
  assert.equal(tabLabel("questions", true), "Questions");
});

test("periodStage: Edit settings → Open live view → Release scores → Results", () => {
  const NOW = Date.parse("2026-12-10T15:00:00Z");
  const base = {
    opensAt: "2026-12-10T14:00:00Z",
    closesAt: "2026-12-10T16:00:00Z",
    archived: false,
    release: "manual" as const,
    released: false,
    stillTaking: 0,
    counts: { notStarted: 3, inProgress: 0, submitted: 0, missing: 0 },
  };
  assert.deepEqual(periodStage({ ...base, opensAt: "2026-12-11T14:00:00Z" }, NOW), { stage: "not_open", next: "settings", primary: false });
  assert.deepEqual(periodStage(base, NOW), { stage: "open", next: "live", primary: false });
  assert.deepEqual(periodStage({ ...base, counts: { ...base.counts, inProgress: 2 } }, NOW), { stage: "live", next: "live", primary: true });
  const closed = { ...base, closesAt: "2026-12-10T14:30:00Z", counts: { notStarted: 0, inProgress: 0, submitted: 5, missing: 1 } };
  assert.deepEqual(periodStage(closed, NOW), { stage: "closed", next: "release", primary: true });
  assert.deepEqual(periodStage({ ...closed, released: true }, NOW), { stage: "released", next: "results", primary: false });
  assert.deepEqual(periodStage({ ...closed, release: "after_close" }, NOW), { stage: "released", next: "results", primary: false });
  assert.deepEqual(periodStage({ ...closed, release: "after_close", stillTaking: 1 }, NOW), { stage: "closed", next: "results", primary: false });
  assert.deepEqual(periodStage({ ...closed, release: "on_submit" }, NOW), { stage: "closed", next: "results", primary: false });
  // Someone still working after the close (extra time) keeps it live.
  assert.deepEqual(periodStage({ ...closed, counts: { ...closed.counts, inProgress: 1 } }, NOW), { stage: "live", next: "live", primary: true });
  // No close time: open until Close now.
  assert.equal(periodStage({ ...base, closesAt: null }, NOW).stage, "open");
  assert.deepEqual(periodStage({ ...closed, archived: true }, NOW), { stage: "archived", next: "results", primary: false });
  assert.deepEqual(periodStage({ ...base, archived: true }, NOW), { stage: "archived", next: null, primary: false });
});

test("studentsBar: widths and the counts line", () => {
  assert.deepEqual(studentsBar({ notStarted: 3, inProgress: 17, submitted: 11, missing: 0 }), {
    submitted: 35.5,
    inProgress: 54.8,
    text: "11 submitted · 17 in progress · 3 not started",
  });
  assert.equal(studentsBar({ notStarted: 0, inProgress: 0, submitted: 28, missing: 2 }).text, "28 submitted · 2 missing");
  assert.deepEqual(studentsBar({ notStarted: 0, inProgress: 0, submitted: 0, missing: 0 }), { submitted: 0, inProgress: 0, text: "No students yet" });
});

test("headerPrimary: live first, then needs attention, then Assign…", () => {
  assert.deepEqual(headerPrimary([{ periodId: "p3", label: "Period 3" }], 4, true), { kind: "live", label: "Live now in Period 3", periodId: "p3" });
  assert.deepEqual(headerPrimary([{ periodId: "a", label: "A" }, { periodId: "b", label: "B" }], 0, false), { kind: "live", label: "Live now in 2 periods", periodId: null });
  assert.deepEqual(headerPrimary([], 3, true), { kind: "attention", label: "Needs attention · 3" });
  assert.deepEqual(headerPrimary([], 0, true), { kind: "assign" });
  assert.equal(headerPrimary([], 0, false), null);
});
