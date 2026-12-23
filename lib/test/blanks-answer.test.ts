import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BLANKS_LEFT,
  bankProblem,
  blankFromWord,
  layoutOf,
  wordBank,
  blankKeyLine,
  blanksProblem,
  printedBlanks,
  readBlanks,
  blankNumber,
  blankProblem,
  blankRight,
  blanksLine,
  blanksPayload,
  blanksPoints,
  blankWidth,
  blankWindow,
  capitalsMatter,
  checkBlanks,
  isNumberBlank,
  newBlank,
  specFromKey,
  type BlankSpec,
} from "@/lib/blanks-answer";
import { lookAlikes } from "@/lib/look-alike-words";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { renderRich } from "@/lib/rich-render";

const typed = (answers: string[], rule: BlankSpec["rule"] = "exact", matchCase = false): BlankSpec => ({ ...newBlank(), answers, rule, matchCase });
const dropdown = (options: string[], correct: number): BlankSpec => ({ ...newBlank(), kind: "dropdown", options, correct });

test("the same check as the database: exact, one typo, contains, capitals, numbers, dropdowns, spaces", () => {
  const specs = [
    typed(["carbon dioxide"]),
    typed(["hydroxide"], "typo"),
    typed(["oxygen"], "contains"),
    typed(["NaCl"], "exact", true),
    typed(["4", "4.5"]),
    dropdown(["H₂O", "CO₂"], 1),
  ];
  assert.deepEqual(checkBlanks(specs, ["  Carbon   dioxide ", "hydroxid", "it is oxygen gas", "NaCl", "4.0", "CO₂"]).results, [true, true, true, true, true, true]);
  assert.deepEqual(checkBlanks(specs, ["carbon-dioxide", "hydroxde ", "oxy", "nacl", "+4.50", "H₂O"]).results, [false, true, false, false, true, false]);
  const r = checkBlanks(specs, ["", "hidroxyde", "OXYGEN", "NaCl ", "four", "co₂"]);
  assert.deepEqual(r.results, [false, false, true, true, false, false]);
  assert.equal(r.right, 2);
  assert.equal(r.isCorrect, false);
});

type Case = { blank: { answers: string[]; rule?: BlankSpec["rule"]; match_case?: boolean; never?: string[]; tolerance_kind?: BlankSpec["close"]; tolerance?: string }; cases: [string, boolean][] };
const shared = JSON.parse(readFileSync(new URL("./blank-cases.json", import.meta.url), "utf8")) as { numbers: [string, string | null][]; check: Case[] };

test("the shared cases: what's a number, and what's right", () => {
  for (const [text, plain] of shared.numbers) assert.equal(blankNumber(text), plain, JSON.stringify(text));
  for (const { blank, cases } of shared.check) {
    const spec: BlankSpec = {
      ...typed(blank.answers, blank.rule, blank.match_case),
      never: blank.never ?? [],
      close: blank.tolerance_kind ?? "exact",
      tolerance: blank.tolerance ?? "",
    };
    assert.equal(blankProblem(spec, 1), null, JSON.stringify(blank));
    for (const [given, right] of cases) assert.equal(blankRight(spec, given), right, `${JSON.stringify(blank)} ${given}`);
  }
});

test("how close and never accept: their problems, payload and the teacher's line", () => {
  const near = { ...typed(["2.66"]), close: "percent" as const, tolerance: "1" };
  assert.equal(blankWindow(near), "accepts 2.6334 to 2.6866");
  assert.equal(blankProblem({ ...near, tolerance: "" }, 1), "Type how close counts for blank 1 as a number of 0 or more.");
  assert.equal(blankProblem({ ...near, tolerance: "101" }, 1), "Blank 1 can be within 100% at most.");
  assert.deepEqual(blanksPayload([{ ...near, never: ["left over"] }]), [
    { kind: "typed", answers: ["2.66"], rule: "exact", match_case: false, never: [], tolerance_kind: "percent", tolerance: "1" },
  ]);
  const word = { ...typed(["sulfate"], "typo"), never: ["Sulfite", " "], close: "percent" as const, tolerance: "1" };
  assert.deepEqual(blanksPayload([word]), [
    { kind: "typed", answers: ["sulfate"], rule: "typo", match_case: false, never: ["Sulfite"], tolerance_kind: "exact", tolerance: null },
  ]);
  assert.equal(blankProblem({ ...word, never: ["Sulfate"] }, 2), "Blank 2 both accepts and never accepts “sulfate”. Take it out of one of them.");
  const key = { position: 1, correct_option: null, rule: "typo" as const, match_case: false, shuffle: true };
  assert.equal(
    blankKeyLine({ ...key, kind: "typed", answers: ["sulfate"], never: ["sulfite"], tolerance_kind: "exact", tolerance: null }),
    "Blank 1: sulfate · Allow one typo · Never accepts sulfite",
  );
  assert.equal(
    blankKeyLine({ ...key, kind: "number", answers: ["2.66"], never: [], tolerance_kind: "percent", tolerance: 1 }),
    "Blank 1: 2.66 · Checked as a number (accepts 2.6334 to 2.6866)",
  );
});

test("look-alike words suggested for Never accept", () => {
  assert.deepEqual(lookAlikes(["Sodium sulfate"]), ["Sodium sulfite", "Sodium sulfide"]);
  assert.deepEqual(lookAlikes(["chloride"]), ["chlorate", "chlorite", "chlorine"]);
  assert.deepEqual(lookAlikes(["alkane", "alkene"]), ["alkyne"]);
  assert.deepEqual(lookAlikes(["water"]), []);
});

test("numbers, capitals and widths", () => {
  assert.equal(isNumberBlank(typed(["2", ""])), true);
  assert.equal(isNumberBlank(typed(["2", "two"])), false);
  assert.equal(capitalsMatter("NaCl"), true);
  assert.equal(capitalsMatter("mL"), true);
  assert.equal(capitalsMatter("Hydroxide"), false);
  assert.equal(capitalsMatter("iron"), false);
  assert.equal(blankRight(typed(["Co"], "exact", true), "CO"), false);
  assert.deepEqual([typed(["carbon dioxide"]), typed(["2"]), typed(["NaCl"]), dropdown(["a", "b"], 0)].map(blankWidth), [16, 6, 6, null]);
});

test("words, points, problems and the payload", () => {
  assert.equal(blanksLine(2, 3), "Not quite. 2 of 3 blanks are right.");
  assert.equal(blanksLine(0, 1), "Not quite. 0 of 1 blank is right.");
  assert.equal(blanksPoints(4, 3, 4), 3);
  assert.equal(blanksPoints(1, 1, 3), 0.33);
  assert.equal(blankProblem(typed([" "]), 2), "Blank 2 needs a right answer.");
  assert.equal(blankProblem(dropdown(["a", "a"], 0), 1), "Blank 1 has the same option twice.");
  assert.equal(blankProblem(dropdown(["a", ""], 0), 1), "Fill in every option of blank 1, or remove the empty ones.");
  assert.equal(blankProblem(dropdown(["a", "b"], 1), 1), null);
  assert.deepEqual(blanksPayload([typed([" x ", ""], "typo"), dropdown(["a", "b"], 1)]), [
    { kind: "typed", answers: ["x"], rule: "typo", match_case: false, never: [], tolerance_kind: "exact", tolerance: null },
    { kind: "dropdown", options: ["a", "b"], correct: 2, shuffle: true },
  ]);
  assert.deepEqual(specFromKey({ position: 1, kind: "dropdown", answers: ["a", "b"], correct_option: 2, rule: "exact", match_case: true, shuffle: false, never: [], tolerance_kind: "exact", tolerance: null }).correct, 1);
});

test("rich text: a blank is kept in question text only, numbered in order; plain text says [blank n]", () => {
  const html = '<p>Fe(OH)<sub>2</sub> is iron(II) <span data-blank="7"></span>. It is <span data-blank="1" data-key="x"></span>.</p>';
  const safe = sanitizeRich(html, "question");
  assert.equal(safe, '<p>Fe(OH)<sub>2</sub> is iron(II) <span data-blank="1"></span>. It is <span data-blank="2"></span>.</p>');
  assert.equal(richToPlain(safe, "question"), "Fe(OH)2 is iron(II) [blank 1]. It is [blank 2].");
  assert.equal(sanitizeRich(html, "short").includes("data-blank"), false);
  assert.equal(sanitizeRich(html, "full").includes("data-blank"), false);
  assert.ok(renderRich(safe, "question").includes('data-blank-slot="2"'));
  assert.ok(renderRich(safe, "question", undefined, { blank: (n) => `[${n}]` }).includes("iron(II) [1]."));
  // A paragraph that's only a blank is kept.
  assert.equal(sanitizeRich('<p><span data-blank="1"></span></p>', "question"), '<p><span data-blank="1"></span></p>');
});

test("the key in words, paper, and what a form posted", () => {
  const typed = { position: 1, kind: "typed" as const, answers: ["H2O", "water"], correct_option: null, rule: "typo" as const, match_case: true, shuffle: true, never: [], tolerance_kind: "exact" as const, tolerance: null };
  assert.equal(blankKeyLine(typed), "Blank 1: H2O (or water) · Allow one typo · Capitals must match");
  assert.equal(blankKeyLine({ ...typed, position: 2, kind: "number", answers: ["4"] }), "Blank 2: 4 · Checked as a number");
  assert.equal(
    blankKeyLine({ ...typed, position: 3, kind: "dropdown", answers: ["ionic", "covalent"], correct_option: 2 }),
    "Blank 3: covalent (from ionic / covalent)",
  );
  assert.equal(printedBlanks("Water is [blank 1]; salt is [blank 2].", [null, ["ionic", "covalent"]]), "Water is __________; salt is (ionic / covalent).");

  const form = (blanks: string) => {
    const f = new FormData();
    f.set("blanks", blanks);
    return f;
  };
  assert.deepEqual(readBlanks(form('[{"kind":"typed"}]')), [{ kind: "typed" }]);
  assert.equal(readBlanks(form("not json")), null);
  assert.equal(readBlanks(form('{"kind":"typed"}')), null);
  assert.equal(blanksProblem("[blank 1] and [blank 2]", [{}, {}]), null);
  assert.match(blanksProblem("No blank", [])!, /^Add a blank to the question/);
  assert.match(blanksProblem("[blank 1] and [blank 2]", [{}])!, /Reload/);
  assert.match(blanksProblem("[blank 1]", null)!, /Reload/);
  assert.match(BLANKS_LEFT, /Choose Fill in the blanks/);
});

test("word bank: one list for the question, checked like a menu", () => {
  const bank = (word: string, extra: string[] = []): BlankSpec => ({ ...newBlank(), kind: "bank", answers: [word], extra });
  const specs = [bank("ionic", ["metallic", " "]), bank("covalent"), typed(["salt"])];
  assert.deepEqual(wordBank(specs), ["covalent", "ionic", "metallic"]);
  assert.deepEqual(layoutOf(specs).map((l) => [l.kind, l.options]), [["bank", wordBank(specs)], ["bank", wordBank(specs)], ["typed", null]]);
  assert.deepEqual(checkBlanks(specs, ["ionic", "ionic", "salt"]).results, [true, false, true]);
  assert.deepEqual(blanksPayload([specs[0]]), [{ kind: "bank", options: ["ionic", "metallic"], correct: 1 }]);
  assert.equal(bankProblem([bank("ionic")]), "The word bank needs at least 2 different words. Add an extra wrong word.");
  assert.equal(bankProblem([typed(["ionic"])]), null);
  assert.equal(blankProblem(bank(" ", ["x"]), 1), "Blank 1 needs a right answer.");
  assert.equal(blankProblem(bank("a", ["a"]), 1), "Blank 1 has the same word twice.");
  const key = { position: 1, kind: "bank" as const, answers: ["ionic", "metallic"], correct_option: 1, rule: "exact" as const, match_case: true, shuffle: true, never: [], tolerance_kind: "exact" as const, tolerance: null };
  assert.deepEqual([specFromKey(key).answers, specFromKey(key).extra], [["ionic"], ["metallic"]]);
  assert.deepEqual([blankFromWord(" NaCl ").answers, blankFromWord("NaCl").matchCase], [["NaCl"], true]);
});
