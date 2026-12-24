// Rubrics (docs/rubrics-design.md): levels that fill in, which level a score
// reaches, what has to be fixed before saving, and spreadsheets.
import test from "node:test";
import assert from "node:assert/strict";
import { checkRubric, checkRubricUse, fromDraft, KITS, kitDesc, LEVEL_SETS, levelNames, levelOf, overlap, overridden, readRubric, readSpan, rowsLeft, rowsSum, rubricLine, rubricShare, sameScoring, spread, spreadText, toDraft, type Rubric } from "../rubric";
import { blankCsv, parseCsv, readRubricCsv, rubricCsv } from "../rubric-csv";
import { rowResults } from "../rubric-results";

const LAB: Rubric = {
  name: "Lab report",
  scoring: "points",
  order: "high",
  range: true,
  rows: [
    { title: "Data, with \"units\"", desc: "Line one\nLine two", kind: "levels", points: 6, levels: [
      { name: "Right", min: 6, max: 6, desc: "All of it" },
      { name: "Small slip", min: 4, max: 5, desc: "" },
      { name: "Started", min: 1, max: 3, desc: "" },
      { name: "", min: 0, max: 0, desc: "" },
    ] },
    { title: "Safety", desc: "", kind: "points", points: 2, levels: [] },
    { title: "Next time", desc: "", kind: "note", points: 0, levels: [] },
  ],
};

test("a row's points fill in its levels", () => {
  assert.deepEqual(spreadText(4, 3, false), ["4", "2", "0"]);
  assert.deepEqual(spreadText(3, 3, false), ["3", "2", "0"]);
  assert.deepEqual(spreadText(3, 5, false), ["3", "2.5", "1.5", "1", "0"]);
  assert.deepEqual(spreadText(2.5, 3, false), ["2.5", "1", "0"]);
  assert.deepEqual(spreadText(6, 4, true), ["6", "4 to 5", "1 to 3", "0"]);
  // Ranges cover every whole number once.
  for (const [top, n] of [[6, 4], [10, 5], [3, 3], [4, 3], [20, 8]]) {
    const all = spread(top, n, true).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)).sort((a, b) => a - b);
    assert.deepEqual(all, Array.from({ length: top + 1 }, (_, i) => i), `${top} points, ${n} levels`);
  }
  for (const n of [2, 3, 4, 5, 6, 8]) for (const set of Object.keys(LEVEL_SETS) as (keyof typeof LEVEL_SETS)[]) assert.equal(levelNames(set, n).length, n);
  assert.deepEqual([0, 1, 2].map((i) => kitDesc(KITS.lab.rows[0].desc, i, 3)), KITS.lab.rows[0].desc);
  assert.equal(kitDesc(KITS.lab.rows[0].desc, 1, 4), "");
});

test("the level a score reaches: between levels it's the lower one, above the top it's the top", () => {
  const row = LAB.rows[0];
  assert.deepEqual([null, 0, 0.5, 3.5, 4, 5, 6, 9].map((p) => levelOf(row, p)), [-1, 3, 3, 2, 1, 1, 0, 0]);
  assert.equal(levelOf(LAB.rows[1], 2), -1);
  assert.equal(levelOf({ levels: [{ name: "", min: 4, max: 4, desc: "" }, { name: "", min: 2, max: 2, desc: "" }] }, 1), 1);
  assert.equal(rowsLeft(LAB, [6, null, null]), 1);
  assert.equal(rowsLeft({ ...LAB, scoring: "feedback" }, [6, null, null]), 0);
  assert.equal(rowsSum([null, 0, 2.5]), 2.5);
  assert.equal(rowsSum([null, null]), null);
  assert.equal(rubricLine(LAB), "3 rows · 8 points");
});

test("points as typed, overlaps, and what to fix before it saves", () => {
  for (const t of ["1 to 2", "1-2", "2 – 1", " 1to2 "]) assert.deepEqual(readSpan(t), { min: 1, max: 2 }, t);
  assert.deepEqual(readSpan("2.5"), { min: 2.5, max: 2.5 });
  for (const t of ["", "a", "1 to", "1,2,3", "-1"]) assert.equal(readSpan(t), null, t);
  const d = toDraft(LAB);
  assert.deepEqual(fromDraft(d).rubric, LAB);
  assert.equal(overlap(d.rows[0]), null);
  d.rows[0].levels[1].points = "3 to 5";
  assert.equal(overlap(d.rows[0]), 3);
  d.rows[0].levels[1].points = "x";
  assert.match(fromDraft(d).problem!, /Small slip/);
  assert.match(fromDraft({ ...d, rows: [] }).problem!, /Add a row/);
  assert.match(checkRubric({ ...LAB, name: " " }) as string, /name/);
  assert.match(checkRubric({ ...LAB, rows: [{ title: "", points: 3 }] }) as string, /row 1/);
  assert.equal(checkRubric("x"), "Reload the page and try again.");
  // Old rows: a name and points.
  assert.deepEqual(readRubric({ name: "Old", rows: [{ title: "Setup", points: 4 }] })!.rows[0], { title: "Setup", desc: "", kind: "points", points: 4, levels: [] });
  const use = checkRubricUse({ rubric: { ...LAB, scoring: "feedback" }, sets_score: true, self_score: true });
  assert.ok(typeof use !== "string" && !use.sets_score && use.self_score && use.show_before);
  assert.match(checkRubricUse({ rubric: { ...LAB, rows: [LAB.rows[2]] } }) as string, /row with points/);
});

test("only names and points matter to scores already given", () => {
  const words = { ...LAB, name: "Other", rows: LAB.rows.map((r) => ({ ...r, desc: "new" })) };
  assert.ok(sameScoring({ rubric: LAB, sets_score: true }, { rubric: words, sets_score: true }));
  assert.ok(!sameScoring({ rubric: LAB, sets_score: true }, { rubric: LAB, sets_score: false }));
  assert.ok(!sameScoring({ rubric: LAB, sets_score: true }, null));
  assert.ok(sameScoring(null, null));
});

test("a spreadsheet comes back as it went out, and Canvas's file reads", () => {
  const back = readRubricCsv(`\uFEFF${rubricCsv(LAB)}`).rubrics!;
  assert.equal(back.length, 1);
  assert.deepEqual(back[0].gaps, []);
  assert.deepEqual(fromDraft(back[0].draft).rubric, LAB);
  const two = readRubricCsv(
    "Rubric Name,Criteria Name,Criteria Description,Criteria Enable Range,Rating Name,Rating Description,Rating Points,Rating Name,Rating Description,Rating Points\n" +
      'A,Claim,,false,Full,,4,None,,0\nB,"Data, all",,false,Good,,"2,5",Poor,,\n',
  ).rubrics!;
  assert.deepEqual(two.map((r) => r.draft.name), ["A", "B"]);
  assert.deepEqual(two[1].gaps, [{ line: 3, row: 0, level: 1 }]);
  assert.equal(two[1].draft.rows[0].levels[0].points, "2.5");
  assert.equal(readRubricCsv(blankCsv()).rubrics![0].draft.rows.length, 2);
  assert.match(readRubricCsv("Name,Points\nA,2").problem!, /columns/);
  assert.match(readRubricCsv("Criteria Name,Rating Name,Rating Points\n").problem!, /no rows/);
  assert.match(rubricCsv({ ...LAB, name: "=1+1" }), /'=1\+1/);
  assert.deepEqual(parseCsv('a;b\r\n"x\ny";2\n\nz;3').map((r) => [r.line, ...r.cells]), [[1, "a", "b"], [2, "x\ny", "2"], [5, "z", "3"]]);
});

test("a question's points are the rows' share, once every row is scored", () => {
  const r = rubricOf([4, 4]);
  assert.equal(rubricShare(r, [3, null], 4), null);
  assert.equal(rubricShare(r, [3, 4], 8), 7);
  assert.equal(rubricShare(r, [3, 4], 4), 3.5);
  assert.equal(rubricShare(r, [6, 4], 4), 4, "never more than the question is worth");
});

test("what the rubric gave shows only when the teacher made the score something else", () => {
  const r = rubricOf([4, 4]);
  assert.equal(overridden(r, [3, 4], 8), 7);
  assert.equal(overridden(r, [3, 4], 7), null, "the same score");
  assert.equal(overridden(r, [3, null], 8), null, "a row has no score");
  assert.equal(overridden(r, [3, 4], null), null);
  assert.equal(overridden(r, [3, 4], 4, 4), 3.5, "scaled to the question");
  assert.equal(overridden(r, [3, 4], 3.5, 4), null);
  assert.equal(overridden(rubricOf([3, 3]), [1, 1], 1.67, 5), null);
  assert.equal(overridden(rubricOf([3, 3]), [1, 1], 1.66, 5), null, "a cent of rounding isn't a change");
});

test("class results: averages, who is at each level, the lowest row, and older rubrics left out", () => {
  const r = rubricOf([4, 2]);
  const s = (id: string, points: (number | null)[], by = r) => ({ studentId: id, name: id, rows: { rubric: by, points } });
  const got = rowResults(r, [s("a", [4, 1]), s("b", [2, 0]), s("c", [4, 2], rubricOf([5, 2])), { studentId: "d", name: "d", rows: null }]);
  assert.equal(got.graded, 2);
  assert.equal(got.earlier, 1);
  assert.deepEqual(got.rows.map((x) => [x.average, x.lowest]), [[75, false], [25, true]]);
  assert.deepEqual(got.rows[0].levels, [{ label: "4 points", students: ["a"] }, { label: "2 points", students: ["b"] }]);
});

function rubricOf(points: number[]): Rubric {
  return { name: "R", scoring: "points", order: "high", range: false, rows: points.map((p, i) => ({ title: `Row ${i}`, desc: "", kind: "points", points: p, levels: [] })) };
}
