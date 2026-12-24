import assert from "node:assert/strict";
import { test } from "node:test";
import { classGrade } from "@/lib/class-grade";
import { dayOfIso, gradeGraph, lookOf, toGraphClass, utcDay, type GraphChoice } from "@/lib/grade-graph";
import { gradeTrack, gradeTracks } from "@/lib/grades-over-time";
import { DEFAULT_LETTERS } from "@/lib/letters";
import { toStudentClassGrade, type ClosedGrade, type RawClassGrade, type RawItem } from "@/lib/student-class-grade";

const NOW = Date.parse("2026-11-16T20:00:00Z");
const at = (day: string, time = "12:00:00") => `2026-${day}T${time}Z`;

type Item = Partial<RawItem> & { id: string };
type Past = { counted?: string | null; first?: string | null; atDue?: number | null; changed?: string | null; log?: { at: string; kind: "fill" | "curve" | "set" | "mark" | "excused"; value: unknown }[] };
const terms = (over: Record<string, unknown> = {}) => ({
  starts_on: "2026-08-17", s1_ends_on: "2026-12-18", s2_starts_on: "2027-01-05", ends_on: "2027-06-01", today: "2026-11-16", current: 1, only: null, ...over,
});

/** A class with one category unless told otherwise; each item with its history. */
function page(items: [Item, Past?][], over: Partial<RawClassGrade> = {}, closed: ClosedGrade[] = []) {
  const raw: RawClassGrade = {
    current_year: true, terms: null, weighted: false, letters: { scale: DEFAULT_LETTERS.scale, round_up: true },
    categories: [{ id: "c", name: "Work", weight: 100 }], periods: ["p"],
    items: items.map(([{ id, ...r }]): RawItem => ({
      kind: "test", item_id: id, activity_id: `a-${id}`, class_id: "p", category_id: "c", title: id, test_kind: "test", lab_id: null, graded: true, points: 100,
      opens_at: at("08-20"), due_at: at("10-01"), status: "graded", grade_pct: null, score_pct: r.grade_pct ?? null, released: true, term: null, part: null, ...r,
    })),
    extra: [],
    times: Object.fromEntries(items.map(([i, h]) => [i.id, { handed_at: null, counted_at: h?.counted ?? null, changed_at: h?.changed ?? null, can_hand_in: false, most: null, skills: null, skills_done: null }])),
    history: Object.fromEntries(items.map(([i, h]) => [i.id, { first_at: h?.first ?? null, at_due: h?.atDue ?? null, log: h?.log ?? [] }])),
    missing_percent: 0, joined_at: at("08-01"), extra_at: {},
    ...over,
  };
  return toStudentClassGrade(raw, null, closed);
}
const stepsOf = (g: ReturnType<typeof page>, stretch = 0) => gradeTrack("k", "Chem", g, NOW).stretches[stretch]?.steps.map((s) => [new Date(s.at).toISOString().slice(5, 10), s.grade === null ? null : Math.round(s.grade * 10) / 10, s.n]) ?? [];
const whys = (g: ReturnType<typeof page>) => gradeTrack("k", "Chem", g, NOW).stretches[0].steps.map((s) => s.why.map((w) => w.text));

test("each score moves the grade the day it came in, and the line ends on the real grade", () => {
  const g = page([[{ id: "One", grade_pct: 80 }, { first: at("10-01"), counted: at("10-02") }], [{ id: "Two", grade_pct: 100, due_at: at("10-08") }, { first: at("10-08"), counted: at("10-09") }]]);
  assert.deepEqual(stepsOf(g), [["10-02", 80, 1], ["10-09", 90, 2]]);
  assert.equal(gradeTrack("k", "Chem", g, NOW).stretches[0].steps.at(-1)!.grade, g.grade.overall);
  assert.deepEqual(whys(g), [["One, 80 of 100"], ["Two, 100 of 100"]]);
});

test("late work: missing from its due date, waiting once it's handed in, then its score", () => {
  const g = page([[{ id: "One", grade_pct: 80 }, { first: at("09-20"), counted: at("09-20") }], [{ id: "Late", points: 50, status: "late", grade_pct: 90 }, { first: at("10-05"), counted: at("10-07") }]]);
  assert.deepEqual(stepsOf(g), [["09-20", 80, 1], ["10-01", 53.3, 2], ["10-05", 80, 1], ["10-07", 83.3, 2]]);
  assert.deepEqual(whys(g).slice(1).flat(), ["Late was due and not handed in, so it counts as 0", "Late was handed in and is waiting for a score", "Late was handed in late: 45 of 50"]);
});

test("missing work counts from its due date, as the class says; not before the student joined", () => {
  const missing: [Item, Past] = [{ id: "Gone", status: "missing", grade_pct: 50, score_pct: null }, { counted: at("10-01") }];
  const one: [Item, Past] = [{ id: "One", grade_pct: 80 }, { first: at("09-20"), counted: at("09-20") }];
  const g = page([one, missing], { missing_percent: 50 });
  assert.deepEqual(stepsOf(g), [["09-20", 80, 1], ["10-01", 65, 2]]);
  assert.match(whys(g)[1][0], /counts as 50%$/);
  const late: [Item, Past] = [{ id: "Late", status: "late", grade_pct: 90 }, { first: at("10-20"), counted: at("10-20") }];
  assert.deepEqual(stepsOf(page([late], { joined_at: at("10-10") })), [["10-20", 90, 1]], "due before they joined: never missing");
});

test("a score not shared yet says nothing, and neither does excused work or work still open", () => {
  const g = page([
    [{ id: "One", grade_pct: 80 }, { first: at("09-20"), counted: at("09-20") }],
    [{ id: "Hidden", status: "score_hidden", released: false }, { first: at("09-30") }],
    [{ id: "Excused", status: "excused" }, { counted: at("10-01"), log: [{ at: at("10-03"), kind: "excused", value: true }] }],
    [{ id: "Open", status: "in_progress", score_pct: 40, due_at: at("12-01") }, { counted: at("12-01") }],
  ]);
  assert.deepEqual(stepsOf(g), [["09-20", 80, 1]]);
  assert.ok(!JSON.stringify(gradeTrack("k", "Chem", g, NOW)).match(/Hidden|Excused|Open/));
  assert.deepEqual(gradeTrack("k", "Chem", page([[{ id: "Hidden", status: "score_hidden", released: false }, {}]]), NOW).stretches, []);
});

test("practice counts what it was at its due date, then what it became", () => {
  const g = page([[{ id: "Skills", kind: "practice", grade_pct: 100 }, { atDue: 60, counted: at("10-04") }]]);
  assert.deepEqual(stepsOf(g), [["10-01", 60, 1], ["10-04", 100, 1]]);
  assert.deepEqual(stepsOf(page([[{ id: "Skills", kind: "practice", grade_pct: 60 }, { atDue: 60, counted: at("10-01") }]])), [["10-01", 60, 1]]);
  assert.deepEqual(stepsOf(page([[{ id: "Skills", kind: "practice", grade_pct: 100 }, { atDue: 0, counted: at("10-04") }]])), [["10-01", 0, 1], ["10-04", 100, 1]], "not started when it was due");
});

test("a curve and a typed score move the line the day the teacher made them, and can be undone", () => {
  const item: Item = { id: "Unit", grade_pct: 70, curve: 10 };
  const g = page([[item, { first: at("10-01"), counted: at("10-02"), log: [
    { at: at("10-05"), kind: "set", value: 60 }, { at: at("10-06"), kind: "set", value: null }, { at: at("10-20"), kind: "curve", value: 10 },
  ] }]]);
  assert.deepEqual(stepsOf(g), [["10-02", 70, 1], ["10-05", 60, 1], ["10-06", 70, 1], ["10-20", 80, 1]]);
  assert.equal(whys(g).at(-1)![0], "The teacher curved Unit: now 80 of 100");
  // Typed over: two lines with one time, and one change.
  const twice = page([[{ id: "Oral", status: "not_started", due_at: null, set: 72 }, { log: [{ at: at("10-03"), kind: "set", value: 60 }, { at: at("10-07"), kind: "set", value: null }, { at: at("10-07"), kind: "set", value: 72 }] }]]);
  assert.deepEqual(whys(twice), [["Oral, 60 of 100, entered by the teacher"], ["The teacher changed Oral: now 72 of 100"]]);
  // A filled-in 50 is replaced by the real score.
  const filled = page([[{ id: "Fill", grade_pct: 90, filled: 50 }, { first: at("10-10"), counted: at("10-12"), log: [{ at: at("10-03"), kind: "fill", value: 50 }] }]]);
  assert.deepEqual(stepsOf(filled), [["10-01", 0, 1], ["10-03", 50, 1], ["10-12", 90, 1]]);
  assert.equal(whys(filled)[1][0], "Fill, 50 of 100, entered by the teacher");
});

test("a change from before changes were logged: the end is still the real grade", () => {
  const g = page([[{ id: "Old", grade_pct: 70, curve: 10 }, { first: at("10-01"), counted: at("10-02") }]]);
  assert.deepEqual(stepsOf(g), [["10-02", 80, 1]]);
  // Typed with nothing handed in, no due date and no history at all.
  const typed = page([[{ id: "Oral", status: "not_started", due_at: null, set: 95 }, { changed: at("10-09") }]]);
  assert.deepEqual(stepsOf(typed), [["10-09", 95, 1]]);
});

test("a score taken away again leaves a gap, not the old grade", () => {
  const g = page([[{ id: "Set", status: "not_started", due_at: at("12-01") }, { log: [{ at: at("10-01"), kind: "set", value: 90 }, { at: at("10-03"), kind: "set", value: null }] }]]);
  assert.deepEqual(stepsOf(g), [["10-01", 90, 1], ["10-03", null, 0]]);
});

test("weights, dropped scores and extra credit are the real grade's", () => {
  const g = page(
    [
      [{ id: "T", grade_pct: 80 }, { first: at("09-10"), counted: at("09-10") }],
      [{ id: "H1", category_id: "h", grade_pct: 40 }, { first: at("09-12"), counted: at("09-12") }],
      [{ id: "H2", category_id: "h", grade_pct: 90 }, { first: at("09-14"), counted: at("09-14") }],
    ],
    {
      weighted: true, categories: [{ id: "c", name: "Tests", weight: 60 }, { id: "h", name: "Homework", weight: 40, drop: 1 }],
      extra: [{ id: "x", category_id: "h", title: "Moles", points: 5, possible: 10, term: null, part: null }], extra_at: { x: at("09-20") },
    },
  );
  assert.deepEqual(stepsOf(g), [["09-10", 80, 1], ["09-12", 64, 2], ["09-14", 84, 3], ["09-20", 86, 3]]);
  assert.equal(gradeTrack("k", "Chem", g, NOW).stretches[0].steps.at(-1)!.grade, g.grade.overall);
});

test("each semester is its own line; a closed one ends on its saved grade, and one not shared isn't drawn", () => {
  const items: [Item, Past][] = [
    [{ id: "Fall", grade_pct: 80, term: 1 }, { first: at("10-01"), counted: at("10-01") }],
    [{ id: "Spring", grade_pct: 95, term: 2, due_at: at("11-10") }, { first: at("11-10"), counted: at("11-10") }],
  ];
  const now2 = { terms: terms({ s1_ends_on: "2026-10-30", s2_starts_on: "2026-11-02", current: 2 }) };
  const saved = { ...classGrade({ weighted: false, categories: [] }, []), overall: 82, letter: "B−" };
  const line = gradeTrack("k", "Chem", page(items, now2, [{ term: 1, waiting: false, grade: saved }]), NOW);
  assert.deepEqual(line.stretches.map((s) => [s.name, s.endsOn, s.steps.at(-1)!.grade]), [["Semester 1", "2026-10-30", 82], ["Semester 2", null, 95]]);
  assert.deepEqual(line.semester, { name: "Semester 2", startsOn: "2026-11-02", second: true });
  assert.deepEqual(gradeTrack("k", "Chem", page(items, now2, [{ term: 1, waiting: true, grade: null }]), NOW).stretches.map((s) => s.name), ["Semester 2"]);
  // Before Semester 2 starts, only the first.
  assert.deepEqual(gradeTrack("k", "Chem", page(items, { terms: terms() }), NOW).stretches.map((s) => [s.name, s.endsOn]), [["Semester 1", null]]);
  // Grades that carry on: one line, all year.
  const on = gradeTrack("k", "Chem", page(items, { terms: terms({ s1_ends_on: "2026-10-30", s2_starts_on: "2026-11-02", current: 2, rules: { carry_on: true } }) }), NOW);
  assert.deepEqual(on.stretches.map((s) => s.steps.map((p) => p.grade)), [[80, 87.5]]);
  // Quarters: each its own.
  const q = gradeTrack("k", "Chem", page([[{ ...items[0][0], part: 11 }, items[0][1]], [{ ...items[1][0], term: 1, part: 12 }, items[1][1]]], { terms: terms({ quarters: true, q1_ends_on: "2026-10-16", q3_ends_on: "2027-03-12", rules: { terms: "quarters" } }) }), NOW);
  assert.deepEqual(q.stretches.map((s) => [s.name, s.endsOn, s.steps.length]), [["Quarter 1", "2026-10-16", 1], ["Quarter 2", null, 1]]);
});

test("a class from another year is left out, and the others keep their place", () => {
  const g = page([[{ id: "One", grade_pct: 80 }, { first: at("10-01"), counted: at("10-01") }]]);
  const lines = gradeTracks([{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], new Map([["a", { ...g, currentYear: false }], ["c", g]]), NOW);
  assert.deepEqual(lines.map((l) => [l.line.id, l.place]), [["c", 2]]);
});

// ---------------------------------------------------------------------------
// The graph

const TODAY = dayOfIso("2026-11-16");
const choice = (c: Partial<GraphChoice> = {}): GraphChoice => ({ hidden: [], range: "semester", from: null, to: null, day: null, ...c });
/** A class whose scores came in on these days, 100 points each. */
const cls = (place: number, name: string, scores: [string, number][]) =>
  toGraphClass(gradeTrack(name, name, page(scores.map(([d, n], i) => [{ id: `${name} ${i + 1}`, grade_pct: n, due_at: at(d) }, { first: at(d), counted: at(d) }]), { terms: terms() }), NOW), lookOf(place), utcDay, TODAY);
const five: [string, number][] = [["09-01", 90], ["09-08", 90], ["09-15", 90], ["09-22", 90], ["10-01", 90]];
const chem = cls(0, "Chem", [...five, ["11-12", 60]]);
const math = cls(1, "Math", [...five, ["11-05", 96]]);
const art = cls(2, "Art", [["11-01", 50], ["11-02", 70], ["11-03", 90]]);
const none = cls(3, "Health", []);

test("the summary, the rows and the scale", () => {
  const g = gradeGraph([chem, math, art, none], choice(), TODAY, 320);
  assert.equal(g.summary, "1 up, 1 down. Biggest change: Chem, down 5%.");
  assert.deepEqual(g.rows.map((r) => [r.name, r.grade, r.move, r.say]), [
    ["Math", "91% A−", "Up 1%", "Since Oct 1, from 90%"],
    ["Chem", "85% B", "Down 5%", "Since Oct 1, from 90%"],
    ["Art", "70% C−", null, "3 scores so far. The line starts at 5."],
  ]);
  assert.deepEqual([g.grid[0].value, g.grid.at(-1)!.value], [100, 50]);
  assert.deepEqual(g.lines.map((l) => l.id), ["Chem", "Math"], "no line for a class with 3 scores");
  assert.ok(g.early && g.twins, "dotted before 5 scores, dashes where two are the same");
  assert.equal(g.heading, "Now, Mon, Nov 16");
  assert.ok(Math.abs(g.labels[0].at - g.labels[1].at) >= (21 / 320) * 100 - 0.01, "names never cover each other");
});

test("a day picked: what moved, and stepping through the changes", () => {
  const day = dayOfIso("2026-11-12");
  const g = gradeGraph([chem, math], choice({ day }), TODAY, 320);
  assert.equal(g.heading, "Thu, Nov 12: Chem, down 5%");
  assert.deepEqual(g.rows.map((r) => [r.name, r.say]), [["Math", "No change this day"], ["Chem", "Chem 6, 60 of 100"]]);
  assert.deepEqual([g.before, g.after], [dayOfIso("2026-11-05"), null]);
  assert.equal(gradeGraph([chem, math], choice(), TODAY, 320).before, day);
  assert.equal(gradeGraph([chem, math], choice({ day: dayOfIso("2026-10-01") }), TODAY, 320).heading, "Thu, Oct 1: 2 classes changed");
  assert.equal(g.nearest(1), day);
  // Before anything: no grade yet.
  assert.equal(gradeGraph([chem, art], choice({ day: dayOfIso("2026-09-01") }), TODAY, 320).rows.at(-1)!.say, "No grade yet on this day");
});

test("one class, dates, hidden classes and bad dates", () => {
  const only = gradeGraph([chem, math], choice({ hidden: ["Math"], range: "2w" }), TODAY, 200);
  assert.equal(only.summary, "Down 5% since Nov 2, from 90% to 85%.");
  assert.ok(only.one && only.marks.length === 1);
  assert.equal(gradeGraph([chem], choice({ range: "pick", from: dayOfIso("2026-10-05"), to: dayOfIso("2026-10-20") }), TODAY, 200).summary, "No change since Oct 5: 90%.");
  const bad = gradeGraph([chem], choice({ range: "pick", from: TODAY, to: TODAY - 9 }), TODAY, 200);
  assert.ok(!bad.ok);
  assert.equal(gradeGraph([chem], choice({ hidden: ["Chem"] }), TODAY, 200).empty, "hidden");
  assert.equal(gradeGraph([art], choice(), TODAY, 200).empty, "few");
  assert.equal(gradeGraph([none], choice(), TODAY, 200).empty, "hidden");
});

test("a low grade and one past 100% stretch the scale; several things on one day are one step", () => {
  const low = cls(0, "Low", [["09-01", 31], ["09-02", 31], ["09-03", 31], ["09-04", 31], ["09-05", 31]]);
  assert.equal(gradeGraph([low], choice(), TODAY, 200).grid.at(-1)!.value, 30);
  // The first few scores can be anything: they leave the graph, and don't squash it.
  const start = gradeGraph([cls(0, "Start", [["09-01", 0], ["09-02", 100], ["09-03", 100], ["09-04", 100], ["09-05", 100]])], choice(), TODAY, 200);
  assert.deepEqual([start.grid.at(-1)!.value, start.off], [50, true]);
  assert.equal(gradeGraph([cls(0, "Today", [["11-01", 90], ["11-02", 90], ["11-03", 90], ["11-04", 90], ["11-16", 90]])], choice(), TODAY, 200).rows[0].say, "Its line starts here, with 5 scores.");
  const high = cls(0, "High", [["09-01", 104], ["09-02", 104], ["09-03", 104], ["09-04", 104], ["09-05", 104]]);
  assert.equal(gradeGraph([high], choice(), TODAY, 200).grid[0].value, 110);
  const both = cls(0, "Both", [["09-01", 80], ["09-01", 100]]);
  assert.deepEqual(both.stretches[0].steps.map((s) => [s.grade, s.n, s.why.length]), [[90, 2, 2]]);
  assert.match(gradeGraph([both], choice({ day: dayOfIso("2026-09-01") }), TODAY, 200).rows[0].say, / and 1 more$/);
  for (const g of [low, high, both, chem]) assert.ok(!JSON.stringify(gradeGraph([g], choice(), TODAY, 200)).includes("NaN"));
});
