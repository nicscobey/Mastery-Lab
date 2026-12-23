import assert from "node:assert/strict";
import test from "node:test";
import { classGrade, gradeText } from "../class-grade";
import { DEFAULT_LETTERS, fromTyped, letterFor, PLAIN, PLUS_MINUS, roundingText, scaleProblem, startsAt, tidyLetter, toLetters, type TypedRow } from "../letters";

const round = (n: number) => letterFor(n, DEFAULT_LETTERS);

test("rounding up: 89.45 is an A−, 89.44 a B+", () => {
  assert.deepEqual([round(89.45), gradeText(89.45)], ["A−", "89.5%"]);
  assert.deepEqual([round(89.44), gradeText(89.44)], ["B+", "89.4%"]);
});

test("every cutoff, just at and just under, for both scales", () => {
  for (const scale of [PLUS_MINUS, PLAIN]) {
    for (const [i, r] of scale.entries()) {
      if (r.from === 0) continue;
      const up = { scale, roundUp: true };
      assert.equal(startsAt(r.from, true), Number((r.from - 0.55).toFixed(2)));
      assert.equal(letterFor(r.from - 0.55, up), r.letter);
      assert.equal(letterFor(r.from - 0.56, up), scale[i + 1].letter);
      const exact = { scale, roundUp: false };
      assert.equal(letterFor(r.from, exact), r.letter);
      assert.equal(letterFor(r.from - 0.1, exact), scale[i + 1].letter);
    }
  }
});

test("worked-out grades that land a hair under a cutoff still get its letter", () => {
  // Every way to earn exactly 89.45% of 2000 points in three parts.
  for (let a = 0; a <= 600; a += 7) {
    for (let b = 0; b <= 700; b += 11) {
      const c = 1789 - a - b;
      if (c > 700 || c < 0) continue;
      const items = [[a, 600], [b, 700], [c, 700]].map(([earned, points]) => ({ categoryId: null, points, grade: (earned / points) * 100 }));
      const g = classGrade({ weighted: false, categories: [], letters: DEFAULT_LETTERS }, items);
      assert.equal(g.letter, "A−", `${a}, ${b}, ${c}: ${g.overall}`);
      assert.equal(gradeText(g.overall!), "89.5%");
    }
  }
});

test("the letter always matches the number on screen", () => {
  for (let n = 0; n <= 10_500; n += 1) {
    const pct = n / 100;
    for (const roundUp of [true, false]) {
      const l = { scale: PLUS_MINUS, roundUp };
      assert.equal(letterFor(pct, l), letterFor(parseFloat(gradeText(pct)), l), String(pct));
    }
  }
});

test("over 100, 0, no grade, and letters off", () => {
  assert.deepEqual([round(104.2), round(0), round(59.44), letterFor(null, DEFAULT_LETTERS), letterFor(90, null)], ["A", "F", "F", null, null]);
  assert.equal(classGrade({ weighted: false, categories: [], letters: DEFAULT_LETTERS }, []).letter, null);
  assert.equal(classGrade({ weighted: false, categories: [] }, [{ categoryId: null, points: 10, grade: 95 }]).letter, null);
});

test("what the database sends", () => {
  assert.deepEqual(toLetters({ scale: [{ letter: "P", from: "60" }, { letter: "N", from: 0 }], round_up: false }), {
    scale: [{ letter: "P", from: 60 }, { letter: "N", from: 0 }],
    roundUp: false,
  });
  for (const none of [null, undefined, {}, { scale: [] }]) assert.equal(toLetters(none), null);
});

test("a typed scale: the first problem, in words", () => {
  const rows = (...r: [string, string][]): TypedRow[] => r.map(([letter, from], key) => ({ key, letter, from }));
  const say = (...r: [string, string][]) => scaleProblem(rows(...r))?.text ?? null;
  assert.equal(say(["A", "90"], ["F", "0"]), null);
  assert.equal(say(["", "90"], ["F", "0"]), "Type a letter.");
  assert.equal(say(["A", "90"], ["A", "80"], ["F", "0"]), "A is in the scale twice.");
  assert.equal(say(["A", "89.5"], ["F", "0"]), "Type a whole number from 0 to 100.");
  assert.equal(say(["A", "90"], ["B", "92"], ["F", "0"]), "B has to start lower than the letter above it.");
  assert.equal(say(["A", "90"], ["F", "50"]), "The lowest letter has to start at 0.");
  assert.deepEqual([tidyLetter(" A- "), tidyLetter("B+")], ["A−", "B+"]);
  assert.deepEqual(fromTyped(rows(["A-", " 90 "], ["F", "0"])), [{ letter: "A−", from: 90 }, { letter: "F", from: 0 }]);
});

test("rounding in words uses the scale's own numbers", () => {
  assert.equal(roundingText(DEFAULT_LETTERS), "Grades round up from .45: 92.45% counts as 93, an A.");
  assert.equal(roundingText({ scale: PLAIN, roundUp: false }), "Grades aren’t rounded up: A starts at exactly 90%.");
});
