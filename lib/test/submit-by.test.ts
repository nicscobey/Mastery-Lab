// How each assignment is submitted (lib/submit-by.ts, docs/how-submitted-design.md).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHandInSettings } from "@/lib/clean-settings";
import { settingsSummary } from "@/lib/hand-in/settings";
import { homeworkStatus, NOT_CHECKED } from "@/lib/home-calendar";
import { filterMaterials, FIRST_VIEW, type Material, type MaterialView } from "@/lib/materials";
import { isAwaiting, submitByOf, SUBMIT_CHOICES, SUBMIT_HINTS, SUBMIT_LABELS, SUBMIT_PHRASES, SUBMIT_WORDS, submitChoiceOf, takesFiles, takesPaper } from "@/lib/submit-by";

const NOW = new Date("2026-12-31T12:00:00Z");
const past = "2026-12-30T12:00:00Z";
const ahead = "2027-01-02T12:00:00Z";

test("what each thing is: online unless the database says otherwise; nothing for what nobody submits", () => {
  for (const kind of ["practice", "lab", "video", "handin", "test"]) assert.equal(submitByOf(kind), "online");
  for (const kind of ["resource", "link", "file", "notes", "heading", "text", "skill"]) assert.equal(submitByOf(kind), null);
  assert.equal(submitByOf("handin", "paper"), "paper");
  assert.equal(submitByOf("test", "both"), "both");
  assert.equal(submitByOf("handin", "nonsense"), "online");
  assert.equal(submitChoiceOf("both"), "online");
});

test("files and papers", () => {
  assert.deepEqual(SUBMIT_CHOICES.map((c) => [c, takesFiles(c), takesPaper(c)]), [["online", true, false], ["paper", false, true], ["either", true, true], ["class", false, false]]);
  for (const c of SUBMIT_CHOICES) assert.ok(SUBMIT_WORDS[c] && SUBMIT_PHRASES[c] && SUBMIT_LABELS[c] && SUBMIT_HINTS[c]);
});

test("waiting to be checked in: only paper, past due, and not said either way", () => {
  const h = { submitBy: "paper" as const, paper: null, handedIn: false, dueAt: past };
  assert.equal(isAwaiting(h, NOW.getTime()), true);
  assert.equal(isAwaiting({ ...h, submitBy: "either" }, NOW.getTime()), true);
  assert.equal(isAwaiting({ ...h, submitBy: "online" }, NOW.getTime()), false);
  assert.equal(isAwaiting({ ...h, dueAt: ahead }, NOW.getTime()), false);
  assert.equal(isAwaiting({ ...h, dueAt: null }, NOW.getTime()), false);
  assert.equal(isAwaiting({ ...h, paper: "missing" }, NOW.getTime()), false);
  assert.equal(isAwaiting({ ...h, handedIn: true }, NOW.getTime()), false);
});

test("the calendar never calls a paper Missing by itself", () => {
  const h = { dueAt: past, finished: false, late: false };
  assert.equal(homeworkStatus(h, NOW).word, "Missing");
  assert.equal(homeworkStatus({ ...h, unchecked: true, submitBy: "paper" }, NOW).word, NOT_CHECKED);
  assert.equal(homeworkStatus({ ...h, unchecked: true, submitBy: "class" }, NOW).word, "Done");
});

test("saving it: one of the four, and a short place to put it", () => {
  assert.deepEqual(cleanHandInSettings({ submit_by: "paper", submit_note: "  In the   blue tray " }).clean, { submit_by: "paper", submit_note: "In the blue tray" });
  assert.deepEqual(cleanHandInSettings({ submit_note: "" }).clean, { submit_note: "" });
  assert.ok(cleanHandInSettings({ submit_by: "both" }).error);
  assert.match(cleanHandInSettings({ submit_note: "x".repeat(201) }).error!, /200 characters/);
});

test("the Settings line leaves out files when there are none to add", () => {
  assert.equal(settingsSummary(10, 0, "class", "normal", ["photo"], "paper"), "On paper · 10 points · no rubric");
  assert.match(settingsSummary(10, 0, "class", "normal", ["photo"], "either"), /^Online or on paper · 10 points · no rubric · photos/i);
  assert.doesNotMatch(settingsSummary(10, 0, "class", "normal", ["photo"]), /online/i);
});

test("Materials: the filter keeps what's submitted that way", () => {
  const row = (title: string, submitBy: Material["submitBy"]) => ({ id: title, refId: title, kind: "handin", title, state: "shown", submitBy, unitId: null, words: "Yes", due: null, changedAt: past, inside: null }) as unknown as Material;
  const all = [row("A", "online"), row("B", "paper"), row("C", "either"), row("D", null)];
  const kept = (submit: MaterialView["submit"]) => filterMaterials(all, { ...FIRST_VIEW, submit }, () => true).map((m) => m.title);
  assert.ok(kept("paper").includes("B"));
  assert.ok(!kept("paper").includes("A") && !kept("paper").includes("D"));
  assert.equal(kept(FIRST_VIEW.submit).length, 4);
});
