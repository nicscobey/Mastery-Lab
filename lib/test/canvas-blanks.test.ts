// K4: Canvas fill-in questions → Fill in the blanks. Made-up questions only,
// in the shapes Canvas writes (lib/canvas-course/test/made-up-course.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { canvasBlanks } from "@/lib/canvas-blanks";
import { isSkipped, readQuestion, type CourseQuestion } from "@/lib/canvas-course/question";
import { skipGroup } from "@/lib/canvas-course/report";
import { classicBlanks, nqBlanks, shortAnswer } from "@/lib/canvas-course/test/made-up-course";
import { parseXml } from "@/lib/canvas-course/xml";

const one = (source: string) => readQuestion(parseXml(new TextEncoder().encode(source)));
const read = (source: string): CourseQuestion => {
  const q = one(source);
  assert.ok(!isSkipped(q), JSON.stringify(q));
  return q;
};
const why = (source: string) => {
  const q = one(source);
  return isSkipped(q) ? q.reason : "came over";
};

test("New Quizzes: typed and dropdown blanks in one sentence, numbered in the order they appear", () => {
  const q = read(
    nqBlanks(
      "<p>Fe(OH)<sub>2</sub> is iron(II) [bb22] and NaCl is [aa11].</p>",
      [
        { id: "aa11", kind: "dropdown", options: ["ionic", "covalent", "metallic"], right: 0 },
        { id: "bb22", kind: "typed", answers: ["hydroxide"] },
      ],
      { why: "<p>Count the charges.</p>", points: 3 },
    ),
  );
  assert.equal(q.prompt, "Fe(OH)₂ is iron(II) [blank 1] and NaCl is [blank 2].");
  assert.deepEqual(q.blanks, [
    { kind: "typed", answers: ["hydroxide"], rule: "exact", match_case: true },
    { kind: "dropdown", options: ["ionic", "covalent", "metallic"], correct: 1, shuffle: true },
  ]);
  assert.deepEqual([q.choices, q.correct, q.explanation, q.points, q.shuffle], [[], 0, "Count the charges.", 3, false]);
});

test("New Quizzes' three rules: exact minds capitals unless told not to; close enough and contains never do", () => {
  const blank = (b: Parameters<typeof nqBlanks>[1][number]) => read(nqBlanks(`<p>Name: [${b.id}]</p>`, [b])).blanks![0];
  assert.deepEqual(blank({ id: "e1", kind: "typed", answers: ["CO"] }), { kind: "typed", answers: ["CO"], rule: "exact", match_case: true });
  assert.deepEqual(blank({ id: "e2", kind: "typed", answers: ["co"], ignoreCase: true }), { kind: "typed", answers: ["co"], rule: "exact", match_case: false });
  assert.deepEqual(blank({ id: "t1", kind: "typed", answers: ["sulfate"], scoring: "TextCloseEnough", distance: 1, ignoreCase: true }), {
    kind: "typed",
    answers: ["sulfate"],
    rule: "typo",
    match_case: false,
    never: ["sulfite", "sulfide"],
  });
  assert.deepEqual(blank({ id: "c1", kind: "typed", answers: ["mole"], scoring: "TextContainsAnswer" }), { kind: "typed", answers: ["mole"], rule: "contains", match_case: false });
  // Several accepted answers; spaces tidied.
  assert.deepEqual(blank({ id: "m1", kind: "typed", answers: [" carbon  dioxide ", "CO2"] }), { kind: "typed", answers: ["carbon dioxide", "CO2"], rule: "exact", match_case: true });
});

test("number-only answers: checked as numbers, so their rule and capitals don't matter", () => {
  const q = read(nqBlanks("<p>[n1] Al + [n2] O<sub>2</sub></p>", [
    { id: "n1", kind: "typed", answers: ["4"], scoring: "TextCloseEnough", distance: 1 },
    { id: "n2", kind: "typed", answers: ["3"] },
  ]));
  assert.deepEqual(q.blanks, [
    { kind: "typed", answers: ["4"], rule: "exact", match_case: false },
    { kind: "typed", answers: ["3"], rule: "exact", match_case: false },
  ]);
  assert.equal(q.prompt, "[blank 1] Al + [blank 2] O₂");
});

test("more typos than one: still one typo allowed, and the teacher is told", () => {
  const q = read(nqBlanks("<p>[t9]</p>", [{ id: "t9", kind: "typed", answers: ["chlorine"], scoring: "TextCloseEnough", distance: 2 }]));
  assert.equal(q.blanks![0].kind === "typed" && q.blanks![0].rule, "typo");
  assert.ok(q.warnings.some((w) => /up to 2 typos/.test(w)));
});

test("classic fill in multiple blanks and multiple dropdowns: [name] markers; capitals don't matter (they didn't in Canvas)", () => {
  const typed = read(classicBlanks("<p>Water is [first] and [second].</p>", [
    { name: "second", answers: ["oxygen", "O"] },
    { name: "first", answers: ["hydrogen"] },
  ]));
  assert.equal(typed.prompt, "Water is [blank 1] and [blank 2].");
  assert.deepEqual(typed.blanks, [
    { kind: "typed", answers: ["hydrogen"], rule: "exact", match_case: false },
    { kind: "typed", answers: ["oxygen", "O"], rule: "exact", match_case: false },
  ]);
  const menus = read(
    classicBlanks("<p>A [bond] bond in [salt].</p>", [
      { name: "bond", options: ["ionic", "covalent"], right: 1 },
      { name: "salt", options: ["NaCl", "H2O", "CH4"], right: 0 },
    ], { type: "multiple_dropdowns_question" }),
  );
  assert.equal(menus.prompt, "A [blank 1] bond in [blank 2].");
  assert.deepEqual(menus.blanks, [
    { kind: "dropdown", options: ["ionic", "covalent"], correct: 2, shuffle: true },
    { kind: "dropdown", options: ["NaCl", "H2O", "CH4"], correct: 1, shuffle: true },
  ]);
});

test("classic short answer: one blank at the end of the question, its answers from the scoring rules", () => {
  const q = read(shortAnswer("<p>What gas do plants give off?</p>", ["oxygen", "O2"]));
  assert.equal(q.prompt, "What gas do plants give off?\n\n[blank 1]");
  assert.deepEqual(q.blanks, [{ kind: "typed", answers: ["oxygen", "O2"], rule: "exact", match_case: false }]);
});

test("blanks that don't line up with the text stay behind: Its blanks couldn't be read", () => {
  // A blank missing from the text, or in it twice.
  assert.equal(why(nqBlanks("<p>No marker here.</p>", [{ id: "x1", kind: "typed", answers: ["a"] }])), "blanks");
  assert.equal(why(nqBlanks("<p>[x1] and [x1]</p>", [{ id: "x1", kind: "typed", answers: ["a"] }])), "blanks");
  // A dropdown with no right option, the same option twice, or one option.
  assert.equal(why(classicBlanks("<p>[b]</p>", [{ name: "b", options: ["a", "b"], right: 5 }], { type: "multiple_dropdowns_question" })), "blanks");
  assert.equal(why(nqBlanks("<p>[d1]</p>", [{ id: "d1", kind: "dropdown", options: ["a", "a"], right: 0 }])), "blanks");
  assert.equal(why(nqBlanks("<p>[d1]</p>", [{ id: "d1", kind: "dropdown", options: ["a"], right: 0 }])), "blanks");
  // A rule STEMwise doesn't have.
  assert.equal(why(nqBlanks("<p>[r1]</p>", [{ id: "r1", kind: "typed", answers: ["a.*"], scoring: "TextRegex" }])), "blanks");
  // The text already says "[blank 1]" itself.
  assert.equal(why(nqBlanks("<p>[blank 1] then [x1]</p>", [{ id: "x1", kind: "typed", answers: ["a"] }])), "blanks");
  // More than 20 blanks.
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `k${i}`, kind: "typed" as const, answers: ["a"] }));
  assert.equal(why(nqBlanks(`<p>${many.map((b) => `[${b.id}]`).join(" ")}</p>`, many)), "blanks");
  assert.equal(skipGroup({ type: "fill_in_multiple_blanks_question", reason: "blanks" }), "Fill in the blanks: its blanks couldn't be read");
});

test("20 blanks is the most, and comes over", () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, kind: "typed" as const, answers: [`w${i}`] }));
  const q = read(nqBlanks(`<p>${many.map((b) => `[${b.id}]`).join(" ")}</p>`, many));
  assert.equal(q.blanks!.length, 20);
  assert.ok(q.prompt.endsWith("[blank 19] [blank 20]"));
});

test("the shared reader on its own: a marker by its classic name or its New Quizzes id", () => {
  const label = (ident: string, text: string) => ({ ident, text, answerType: null, scoring: null, ignoreCase: null, distance: null });
  const r = canvasBlanks({
    type: "fill_in_multiple_blanks_question",
    prompt: "A [one] B",
    responses: [{ ident: "response_one", name: "", labels: [label("7", "yes")] }],
    right: [{ respident: "response_one", value: "7" }],
  });
  assert.deepEqual(r, { prompt: "A [blank 1] B", blanks: [{ kind: "typed", answers: ["yes"], rule: "exact", match_case: false }], warnings: [] });
  // No scoring rule names an answer: nothing to accept.
  assert.equal(
    canvasBlanks({ type: "fill_in_multiple_blanks_question", prompt: "[one]", responses: [{ ident: "response_one", name: "", labels: [label("7", "yes")] }], right: [] }),
    null,
  );
});
