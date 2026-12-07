// "Apply to all classes" planning (docs/review-classes-design.md §2).
import test from "node:test";
import assert from "node:assert/strict";
import { changeFromForm, planChange, type PlanClass } from "../apply-to-classes";

const MON = "2026-12-07T13:00:00.000Z";
const TUE = "2026-12-08T13:00:00.000Z";
const FRI = "2026-12-11T20:00:00.000Z";
const NEXT_MON = "2026-12-14T20:00:00.000Z";

const cls = (over: Partial<PlanClass> & { label: string }): PlanClass => ({
  assignmentId: over.label,
  mode: "formative",
  live: true,
  opensAt: MON,
  dueAt: FRI,
  hasAttempts: false,
  gradesFinalized: false,
  referenceSheets: [],
  ...over,
});

const actions = (steps: ReturnType<typeof planChange>) =>
  steps.map((s) => `${s.label}:${s.action}${s.action === "skip" ? `(${s.reason})` : ""}`);

test("closed classes are left out", () => {
  const steps = planChange([cls({ label: "P1" }), cls({ label: "P2", live: false })], { kind: "sheets", sheets: ["solubility"] });
  assert.deepEqual(steps.map((s) => s.label), ["P1"]);
});

test("opens: changes unlocked classes, skips started ones and ones it would open after their due date", () => {
  const steps = planChange(
    [
      cls({ label: "P1" }),
      cls({ label: "P2", hasAttempts: true }),
      cls({ label: "P3", dueAt: MON }),
      cls({ label: "P4", opensAt: TUE }),
      cls({ label: "P5", dueAt: null }),
    ],
    { kind: "opens", opensAt: TUE },
  );
  assert.deepEqual(actions(steps), [
    "P1:change",
    "P2:skip(Students have started, so the opening time is locked.)",
    "P3:skip(It would open after it's due.)",
    "P4:same",
    "P5:change",
  ]);
});

test("due: practice classes only; clearing works; never before opening", () => {
  const classes = [
    cls({ label: "P1" }),
    cls({ label: "P2", mode: "graded" }),
    cls({ label: "P3", dueAt: null }),
    cls({ label: "P4", opensAt: NEXT_MON }),
  ];
  assert.deepEqual(actions(planChange(classes, { kind: "due", dueAt: NEXT_MON })), [
    "P1:change",
    "P2:skip(Graded: deadlines change with Extend.)",
    "P3:change",
    "P4:skip(It would be due before it opens.)",
  ]);
  assert.deepEqual(actions(planChange(classes, { kind: "due", dueAt: null })), [
    "P1:change",
    "P2:skip(Graded: deadlines change with Extend.)",
    "P3:same",
    "P4:change",
  ]);
  assert.deepEqual(actions(planChange([cls({ label: "P1" })], { kind: "due", dueAt: FRI })), ["P1:same"]);
});

test("extend: graded classes only, later deadlines only, not after grades are finalized", () => {
  const steps = planChange(
    [
      cls({ label: "P1", mode: "graded" }),
      cls({ label: "P2", mode: "graded", dueAt: NEXT_MON }),
      cls({ label: "P3", mode: "graded", gradesFinalized: true }),
      cls({ label: "P4" }),
    ],
    { kind: "extend", dueAt: NEXT_MON, reason: "Snow day" },
  );
  assert.deepEqual(actions(steps), [
    "P1:change",
    "P2:skip(The new deadline isn't later than this period's.)",
    "P3:skip(Grades are finalized, so the deadline is locked.)",
    "P4:skip(Practice: change its due date instead.)",
  ]);
});

test("sheets: same set in any order is unchanged; anything else changes, graded or not, started or not", () => {
  const steps = planChange(
    [
      cls({ label: "P1", referenceSheets: ["solubility", "periodic-table"] }),
      cls({ label: "P2", mode: "graded", hasAttempts: true }),
    ],
    { kind: "sheets", sheets: ["periodic-table", "solubility"] },
  );
  assert.deepEqual(actions(steps), ["P1:same", "P2:change"]);
});

test("form: an empty due date is no change (Apply stays disabled); clearing is its own choice", () => {
  const blank = { when: "", reason: "", sheets: [] };
  assert.equal(changeFromForm("due", blank), null);
  assert.equal(changeFromForm("due", { ...blank, when: "  " }), null);
  assert.deepEqual(changeFromForm("due", { ...blank, when: FRI }), { kind: "due", dueAt: FRI });
  assert.equal(changeFromForm("opens", blank), null);
  assert.equal(changeFromForm("extend", { ...blank, when: FRI }), null);
  const clear = changeFromForm("clear-due", blank);
  assert.deepEqual(clear, { kind: "due", dueAt: null });
  assert.deepEqual(
    actions(planChange([cls({ label: "P1" }), cls({ label: "P2", dueAt: null }), cls({ label: "P3", mode: "graded" })], clear!)),
    ["P1:change", "P2:same", "P3:skip(Graded: deadlines change with Extend.)"],
  );
});
