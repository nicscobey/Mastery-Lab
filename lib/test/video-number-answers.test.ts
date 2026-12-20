// N4: number answers in unit videos: the student's question as read from the
// server, the editor's check, the receipt, and the Results tab's
// "most common wrong answer" grouped by value.
import test from "node:test";
import assert from "node:assert/strict";
import { numberQuestionResult, type VideoAnswer } from "@/lib/video-results";
import { questionEarned, questionProblem, questionResultText, toStudentQuestion } from "@/lib/video-questions";

const spec = { answers: [{ kind: "percent" as const, written: "0.250", tolerance: "1" }], sig_figs: 3, unit: "M", unit_aliases: [] };

const raw = (over: Record<string, unknown> = {}) => ({
  id: "q",
  at: 30,
  kind: "number",
  graded: true,
  points: 2,
  prompt: "Molarity?",
  rewatchFrom: 0,
  choices: [],
  asksUnit: true,
  triesAllowed: 2,
  tries: [],
  done: false,
  feedback: null,
  rightChoiceId: null,
  rightNumber: null,
  ...over,
});

test("a number question reads its kind, units box, tries and right answer", () => {
  const q = toStudentQuestion(
    raw({
      tries: [
        { try: 1, choiceId: null, text: "0.25", unit: "M", offPart: "sig_figs", correct: false, at: "t1" },
        { try: 2, choiceId: null, text: "0.250", unit: "M", offPart: null, correct: true, at: "t2" },
      ],
      done: true,
      rightNumber: { written: "0.250", kind: "percent", low: null, high: null, unit: "M" },
    }),
  );
  assert.equal(q.kind, "number");
  assert.equal(q.asksUnit, true);
  assert.deepEqual(
    q.tries.map((t) => [t.text, t.unit, t.offPart, t.correct]),
    [
      ["0.25", "M", "sig_figs", false],
      ["0.250", "M", null, true],
    ],
  );
  assert.deepEqual(q.rightNumber, { written: "0.250", kind: "percent", low: null, high: null, unit: "M" });
  assert.equal(questionResultText(q), "Right on try 2");
  assert.equal(questionEarned(q, "half"), 1);
  assert.equal(questionEarned(q, "full"), 2);
});

test("a number question never trusts a made-up off part or right answer", () => {
  const q = toStudentQuestion(raw({ tries: [{ try: 1, text: "3", offPart: "everything", correct: false, at: "t" }], rightNumber: { kind: "nope" } }));
  assert.equal(q.tries[0].offPart, null);
  assert.equal(q.tries[0].unit, null);
  assert.equal(q.rightNumber, null);
  assert.equal(toStudentQuestion(raw({ asksUnit: "yes" })).asksUnit, false);
});

test("the editor needs a complete number answer and points", () => {
  const base = { kind: "number" as const, prompt: "Molarity?", choices: [], correctIndex: null, points: 1 };
  assert.match(questionProblem({ ...base, number: null }) ?? "", /Finish the number answer/);
  assert.equal(questionProblem({ ...base, number: spec }), null);
  assert.match(questionProblem({ ...base, number: spec, points: 0 }) ?? "", /Points/);
  assert.equal(questionProblem({ ...base, prompt: " ", number: spec }), "Write the question.");
});

const answer = (studentId: string, tryNo: number, text: string, unit: string | null, correctThen: boolean): VideoAnswer => ({
  assignmentId: "va",
  questionId: "q",
  studentId,
  try: tryNo,
  choiceId: null,
  text,
  unit,
  correctThen,
  at: `${studentId}${tryNo}`,
});

test("the most common wrong number groups by value and unit", () => {
  const r = numberQuestionResult({ id: "q" }, [
    answer("a", 1, "0.25", "M", false),
    answer("a", 2, "0.250", "M", true),
    answer("b", 1, "0.250", "mL", false),
    answer("c", 1, "2.5e-1", "M", false),
    answer("d", 1, "0.2500", "M", false),
    answer("e", 1, "0.250", "M", true),
    answer("x", 1, "9", null, false),
  ].map((a) => ({ ...a, questionId: a.studentId === "x" ? "other" : "q" })));
  assert.equal(r.tried, 5);
  assert.equal(r.rightFirstPct, 20);
  // 0.25 M, 2.5e-1 M and 0.2500 M are one answer, shown as first typed; 0.250 mL is another.
  assert.deepEqual(r.commonWrong, { body: "0.25 M", count: 3 });
});

test("nobody answered: no first-try percent and no wrong answer", () => {
  assert.deepEqual(numberQuestionResult({ id: "q" }, []), { tried: 0, rightFirstPct: null, commonWrong: null });
});
