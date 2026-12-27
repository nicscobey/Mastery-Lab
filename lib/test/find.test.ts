import assert from "node:assert/strict";
import { test } from "node:test";
import { classPlaces, findPlaces, findRows, findStudents, homePlaces, matchScore, namesStudent, nearly, pieceOf, wordNote } from "@/lib/find";
import type { Material, MaterialKind } from "@/lib/materials";

const m = (title: string, kind: MaterialKind = "practice", inside: string | null = null, changedAt = "2026-12-01T00:00:00Z") => ({ id: title, title, kind, inside, changedAt }) as Material;

test("one slip in a longer word still matches", () => {
  assert.ok(nearly("titation", "titration"));
  assert.ok(nearly("tirtation", "titration"));
  assert.ok(nearly("molarr", "molar"));
  assert.ok(!nearly("mole", "male"), "short words have to be right");
  assert.ok(!nearly("titan", "titration"));
});

test("a name first, then every word in it, then its words inside", () => {
  assert.ok(matchScore(m("Molar mass"), "molar") > matchScore(m("Finding molar mass"), "molar"));
  assert.ok(matchScore(m("Molar mass hand-in", "handin"), "mass molar") > 0);
  assert.ok(matchScore(m("Périodic table"), "periodic") > 0);
  assert.ok(matchScore(m("Notes", "resource", "Bring a periodic table"), "periodic table") > 0);
  assert.equal(matchScore(m("Gas laws"), "moles"), 0);
});

test("teachers' words from elsewhere find our kinds, and it says so", () => {
  assert.ok(matchScore(m("Molar mass", "handin"), "worksheet") > 0);
  assert.ok(matchScore(m("Molar mass", "handin"), "molar worksheets") > 0);
  assert.equal(matchScore(m("Gas laws", "handin"), "molar worksheet"), 0);
  assert.equal(matchScore(m("Molar mass", "practice"), "worksheet"), 0);
  assert.equal(wordNote("worksheet"), "Worksheets are called hand-ins here.");
  assert.equal(wordNote("announcments"), "Announcements are called class news here.");
  assert.equal(wordNote("quiz"), null);
  assert.ok(matchScore(m("Molar mass", "handin"), "hand-in") > 0);
  assert.ok(matchScore(m("Unit 1", "test"), "quizzes") > 0);
});

test("best first; the same, newest first; and what the server found inside", () => {
  const rows = [m("Old moles", "practice", null, "2026-01-01T00:00:00Z"), m("New moles", "practice", null, "2026-12-01T00:00:00Z"), m("Moles"), m("Gas laws")];
  assert.deepEqual(findRows(rows, "moles").map((r) => r.id), ["Moles", "New moles", "Old moles"]);
  assert.deepEqual(findRows(rows, "zebra", new Set(["Gas laws"])).map((r) => r.id), ["Gas laws"]);
  assert.deepEqual(findRows(rows, "  "), []);
});

test("a skill's questions come after everything else with the words in its name", () => {
  const questions = [1, 2, 3, 4, 5, 6, 7].map((n) => m(`Molar mass question ${n}`, "question", null, "2026-12-20T00:00:00Z"));
  const rows = [...questions, m("Notes", "resource", "Find each molar mass."), m("Finding molar mass", "video"), m("Molar mass hand-in", "handin"), m("Molar mass", "skill")];
  const found = findRows(rows, "molar").map((r) => r.id);
  assert.deepEqual([...found.slice(0, 3)].sort(), ["Finding molar mass", "Molar mass", "Molar mass hand-in"]);
  assert.deepEqual(found.slice(3), [...questions.map((q) => q.id), "Notes"]);
});

test("the words around what was found", () => {
  assert.deepEqual(pieceOf("Show every step.", "every"), { before: "Show ", hit: "every", after: " step." });
  const long = pieceOf(`${"before ".repeat(30)}Molar mass${" after".repeat(30)}`, "molar MASS");
  assert.equal(long?.hit, "Molar mass");
  assert.ok(long!.before.startsWith("…") && long!.after.endsWith("…"));
  assert.equal(pieceOf("Nothing here", "moles"), null);
});

test("pages and settings by their names or another word", () => {
  const places = classPlaces("c", false);
  const first = (q: string, from = places) => findPlaces(from, q)[0]?.name;
  assert.equal(first("late policy"), "Late work");
  assert.equal(first("roster"), "Students");
  assert.equal(first("modules"), "Units");
  assert.equal(first("weights"), "Gradebook categories");
  assert.equal(first("bell schedule", homePlaces), "School calendar");
  assert.deepEqual(findPlaces(places, "zebra"), []);
  // A helper isn't sent to pages they can't open.
  assert.deepEqual(classPlaces("c", true).map((p) => p.name), ["Units", "Students"]);
});

test("students by either name", () => {
  const list = [{ id: "1", name: "Avery Student", place: "Period 2", courseId: "c" }];
  assert.equal(findStudents(list, "stud").length, 1);
  assert.equal(findStudents(list, "avery st").length, 1);
  assert.equal(findStudents(list, "very").length, 0);
  // Spelled as the name is: students come first. A near miss is found, further down.
  assert.equal(namesStudent(list, "ave"), true);
  assert.equal(namesStudent(list, "avrey"), false);
});
