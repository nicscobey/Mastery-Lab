// The last step of assigning (docs/safer-assign-design.md): what the button,
// the question and the missing-due note say.
import assert from "node:assert/strict";
import test from "node:test";
import { periodByPeriod, assignWords, periodNames } from "../assign-words";
import { confirmWords } from "../confirm-text";

const now = Date.parse("2026-12-08T18:00:00Z");
const zone = "America/Los_Angeles";
const thu = "2026-12-10T17:00:00Z";
const fri = "2026-12-11T17:00:00Z";
const row = (label: string, opensAt: string | null = null, dueAt: string | null = fri) => ({ label, opensAt, dueAt });

test("period names", () => {
  assert.equal(periodNames(["Period 2"]), "Period 2");
  assert.equal(periodNames(["Period 3", "Period 5"]), "Periods 3 and 5");
  assert.equal(periodNames(["Period 1", "Period 3", "Period 5"]), "Periods 1, 3 and 5");
  assert.equal(periodNames(["Day A", "Period 5"]), "Day A and Period 5");
  assert.equal(periodNames(["1", "2", "3", "4", "5"]), "5 periods");
});

test("the button says exactly what it will do", () => {
  const button = (rows: ReturnType<typeof row>[]) => assignWords(rows, now, { zone }).button;
  assert.equal(button([]), "Choose periods");
  assert.equal(button([row("Period 3"), row("Period 5")]), "Open to Periods 3 and 5 now");
  assert.equal(button([row("Period 3", "2026-12-08T17:59:00Z")]), "Open to Period 3 now");
  assert.equal(button([row("Period 3", thu), row("Period 5", thu)]), "Open to Periods 3 and 5 on Thu, Dec 10");
  assert.equal(button([row("Period 3", thu), row("Period 5", fri)]), "Assign to Periods 3 and 5");
  assert.equal(button([row("Period 3"), row("Period 5", fri)]), "Assign to Periods 3 and 5");
});

test("only work that opens right away asks first, and says who can start", () => {
  const ask = (rows: ReturnType<typeof row>[], unitHidden = false) => assignWords(rows, now, { zone, unitHidden }).ask;
  assert.equal(ask([]), null);
  assert.equal(ask([row("Period 3", thu)]), null);
  assert.deepEqual(ask([row("Period 3"), row("Period 5")]), { message: "Open to Periods 3 and 5 now? Students can start right away.", action: "Open now" });
  assert.deepEqual(ask([row("Period 3"), row("Period 5", thu)]), {
    message: "Assign to Periods 3 and 5? Students in Period 3 can start right away.",
    action: "Assign",
  });
  assert.equal(ask([row("Period 3")], true)!.message, "Open to Period 3 now? Its unit is hidden, so students see it once you show the unit.");
  // The pop-up: the question as its title, what happens below.
  const words = ask([row("Period 3", null, null)])!;
  assert.deepEqual(confirmWords(words.message, words.action), { title: "Open to Period 3 now?", body: "Students can start right away. No due date is set." });
});

test("a missing due date is pointed out, and for which periods", () => {
  const missing = (rows: ReturnType<typeof row>[]) => assignWords(rows, now, { zone }).missingDue;
  assert.equal(missing([row("Period 3")]), null);
  assert.equal(missing([row("Period 3", thu, null), row("Period 5", thu, null)]), "No due date is set.");
  assert.equal(missing([row("Period 3"), row("Period 5", null, null)]), "No due date is set for Period 5.");
});

test("only some students: how many, and where", () => {
  assert.equal(assignWords([row("Period 2")], now, { zone, students: 3 }).button, "Open to 3 students in Period 2 now");
  assert.equal(assignWords([row("Period 2", thu)], now, { zone, students: 1 }).button, "Open to 1 student in Period 2 on Thu, Dec 10");
  assert.equal(assignWords([row("Period 2"), row("Period 3")], now, { zone, students: 30 }).button, "Open to 30 students in 2 periods now");
});

test("showing or hiding period by period: which it did, and which it didn't and why", () => {
  const why = "Students have started it.";
  const all = ["Period 2", "Period 3", "Period 5"];
  assert.equal(periodByPeriod("Hidden from", all, []), null);
  assert.equal(periodByPeriod("Hidden from", all, [{ label: "Period 3", why }]), "Hidden from Periods 2 and 5. Still shown to Period 3: Students have started it.");
  assert.equal(periodByPeriod("Shown to", all.slice(0, 2), [{ label: "Period 3", why }]), "Shown to Period 2. Not shown to Period 3: Students have started it.");
  // All of them, for one reason: the reason says it.
  assert.equal(periodByPeriod("Hidden from", ["Period 3"], [{ label: "Period 3", why }]), why);
  assert.equal(
    periodByPeriod("Hidden from", all.slice(0, 2), [{ label: "Period 2", why }, { label: "Period 3", why: "Something else." }]),
    "Still shown to Period 2: Students have started it. Still shown to Period 3: Something else.",
  );
});
