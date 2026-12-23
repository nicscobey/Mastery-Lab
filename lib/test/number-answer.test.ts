// Number answers (docs/number-and-picture-questions-design.md, Part 1): the
// page's reading and checking. The same case table is run against the
// database's check in supabase/tests/number-answers.test.mjs, so the page
// and the database always agree.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addPower, checkNumber, flipSign, numberKeySummary, readNumber, sigFigs, showNumber, windowText, type NumberSpec } from "../number-answer";

type ReadCase = { text: string; exponent?: string; plain: string | null; unit?: string | null };
type CheckGroup = { spec: NumberSpec; cases: [string, string | null, boolean, string | null][] };
const cases = JSON.parse(readFileSync(new URL("./number-answer-cases.json", import.meta.url), "utf8")) as {
  read: ReadCase[];
  sigFigs: [string, number][];
  check: CheckGroup[];
};

test("reads what a student types, or says it can't", () => {
  for (const r of cases.read) {
    const got = readNumber(r.text, r.exponent ?? "");
    if (r.plain === null) assert.equal(got, null, JSON.stringify(r));
    else assert.deepEqual([got?.plain, got?.unit ?? null], [r.plain, r.unit ?? null], JSON.stringify(r));
  }
});

test("counts significant figures", () => {
  for (const [plain, n] of cases.sigFigs) assert.equal(sigFigs(plain), n, plain);
});

test("checks an answer against the key: right, or the first part that's off", () => {
  for (const g of cases.check)
    for (const [plain, unit, ok, off] of g.cases) {
      const r = checkNumber(g.spec, plain, unit);
      assert.deepEqual([r.isCorrect, r.offPart], [ok, off], `${JSON.stringify(g.spec)} ${plain} ${unit}`);
    }
});

test("shows numbers and windows in plain words", () => {
  assert.equal(showNumber("6.02e-23"), "6.02 × 10⁻²³");
  assert.match(windowText({ kind: "percent", written: "0.250", tolerance: "1" }) ?? "", /0\.2475 to 0\.2525/);
});

test("the phone keys: the sign of the number or its power, and × 10^", () => {
  assert.deepEqual(["", "890", "-890", "−890", "+5", "6 × 10^", "6 × 10^-2", "6e3", "-6 × 10^3"].map(flipSign), ["-", "-890", "890", "890", "-5", "6 × 10^-", "6 × 10^2", "6e-3", "-6 × 10^-3"]);
  assert.deepEqual(["6.02", "", "-", "6 × 10^2"].map(addPower), ["6.02 × 10^", "10^", "-10^", "6 × 10^2"]);
});

test("the key in one line says when other units count", () => {
  const spec: NumberSpec = { answers: [{ kind: "exact", written: "2" }], sig_figs: null, unit: "L", unit_aliases: [], convert_units: true };
  assert.equal(numberKeySummary(spec), "Answer: 2 exactly · units: L, or the same amount in other units");
});
