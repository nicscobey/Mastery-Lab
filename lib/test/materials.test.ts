import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_VIEW, filterMaterials, groupMaterials, plainText, questionText, readView, seenWords, shortUnit, skillWords, viewWords, writeView, type Material, type MaterialView } from "@/lib/materials";
import type { ItemVisibility } from "@/lib/visibility";

const shown: ItemVisibility = { hidden: false, only: null, showsAt: null } as ItemVisibility;
const hidden: ItemVisibility = { ...shown, hidden: true };
const unit5 = { title: "Unit 5: Chemical Reactions", visibility: "shown" as const, showsAt: null };
const says = (over: Partial<Parameters<typeof seenWords>[0]> = {}) => seenWords({ archived: false, notFinished: false, missing: null, visibility: shown, assigned: true, unit: null, ...over });

let n = 0;
const row = (over: Partial<Material>): Material => ({
  id: `m${(n += 1)}`, refId: "r", kind: "practice", title: "Moles", href: "/x", outside: false, unitId: null, takesUnit: true, state: "shown", words: "Yes", from: null, note: null, marked: false,
  due: null, changedAt: "2026-12-01T00:00:00Z", inside: null, showing: null, canArchive: true, ...over,
});
const view = (over: Partial<MaterialView> = {}): MaterialView => ({ ...FIRST_VIEW, ...over });
const units = [{ id: "u1", title: "Unit 1: Atoms" }, { id: "u2", title: "Unit 2: Moles" }];

test("what students see, in a word", () => {
  assert.equal(says().words, "Yes");
  assert.equal(says({ visibility: { ...shown, only: "P2" } }).words, "Only P2");
  assert.deepEqual([says({ visibility: hidden }).state, says({ visibility: hidden }).words], ["hidden", "Hidden"]);
  assert.equal(says({ archived: true, visibility: hidden }).state, "archived");
});

test("not finished: it can't be shown yet, or a teacher marked it", () => {
  const missing = says({ visibility: hidden, missing: "No questions yet" });
  assert.deepEqual([missing.state, missing.note, missing.marked], ["unfinished", "No questions yet", false]);
  const marked = says({ visibility: hidden, notFinished: true });
  assert.deepEqual([marked.state, marked.note, marked.marked], ["unfinished", "You marked it", true]);
  // What students already see isn't unfinished, whatever its mark says.
  assert.equal(says({ notFinished: true }).state, "shown");
});

test("in a hidden unit: assigned, but students can't see it", () => {
  const inHidden = { ...unit5, visibility: "hidden" as const };
  const a = says({ unit: inHidden });
  assert.deepEqual([a.state, a.note], ["hidden", "Assigned, but Unit 5 is hidden"]);
  assert.equal(says({ unit: inHidden, assigned: false }).note, "Shown, but Unit 5 is hidden");
});

test("from a date: the later of its own and its unit's", () => {
  const early = "2027-01-04T15:00:00Z", late = "2027-01-11T15:00:00Z";
  assert.equal(says({ visibility: { ...shown, showsAt: early }, unit: { ...unit5, visibility: "scheduled", showsAt: late } }).from, late);
  assert.equal(says({ visibility: { ...shown, showsAt: late }, unit: { ...unit5, visibility: "scheduled", showsAt: early } }).from, late);
});

test("a skill: finished once practice can use it", () => {
  const k = { archived: false, active: 6, needed: 4, practices: 0, held: 0 };
  assert.deepEqual([skillWords(k).state, skillWords(k).note], ["unfinished", "6 of the 10 questions it needs"]);
  assert.equal(skillWords({ ...k, active: 0, needed: 10 }).note, "No questions yet");
  assert.equal(skillWords({ ...k, active: 10, needed: 0, practices: 2 }).words, "In 2 practices");
  assert.equal(skillWords({ ...k, held: 3 }).state, "used");
});

test("the view in the address, there and back; what it doesn't know is ignored", () => {
  const v = view({ sort: "due", down: true, show: "hidden", unit: "none", kind: "handins", q: "molar mass" });
  const p = new URLSearchParams(writeView(v));
  assert.deepEqual(readView((k) => p.get(k), []), v);
  assert.equal(writeView(FIRST_VIEW), "");
  const odd = new URLSearchParams("sort=color&show=nope&unit=gone&kind=cats");
  assert.deepEqual(readView((k) => odd.get(k), ["u1"]), FIRST_VIEW);
  assert.equal(readView((k) => (k === "unit" ? "u1" : null), ["u1"]).unit, "u1");
});

test("filters: in a unit or not, kind, and archived only when asked or searched for", () => {
  const rows = [row({ id: "a", unitId: "u1" }), row({ id: "b" }), row({ id: "c", kind: "rubric", takesUnit: false, state: "used" }), row({ id: "d", state: "archived" }), row({ id: "e", kind: "file", unitId: "u2" })];
  const ids = (v: Partial<MaterialView>) => filterMaterials(rows, view(v), () => true).map((m) => m.id).join("");
  assert.equal(ids({}), "abce");
  assert.equal(ids({ unit: "in" }), "ae");
  // Rubrics and class news never go in one, so they aren't "not in a unit".
  assert.equal(ids({ unit: "none" }), "b");
  assert.equal(ids({ unit: "u2" }), "e");
  assert.equal(ids({ kind: "links" }), "e");
  assert.equal(ids({ show: "archived" }), "d");
  assert.equal(ids({ q: "x" }), "abcde");
});

test("orders: newest first, names with numbers, no date last both ways", () => {
  const due = (at: string) => ({ at, varies: false, past: false, closes: false });
  const rows = [row({ id: "a", title: "Unit 10 quiz", changedAt: "2026-12-03T00:00:00Z", due: due("2027-01-08T00:00:00Z") }), row({ id: "b", title: "unit 2 quiz", changedAt: "2026-12-05T00:00:00Z" }), row({ id: "c", title: "Unit 3 quiz", changedAt: "2026-12-04T00:00:00Z", due: due("2027-01-05T00:00:00Z") })];
  const ids = (sort: MaterialView["sort"], down: boolean) => groupMaterials(rows, { sort, down }, units).flatMap((g) => g.rows.map((m) => m.id)).join("");
  assert.equal(ids("changed", true), "bca");
  assert.equal(ids("changed", false), "acb");
  assert.equal(ids("name", false), "bca");
  assert.equal(ids("due", false), "cab");
  assert.equal(ids("due", true), "acb");
});

test("sorted by kind or unit: under headings, with what's in no unit near the end", () => {
  const rows = [row({ kind: "test", unitId: "u2" }), row({ unitId: "u1" }), row({}), row({ kind: "rubric", takesUnit: false })];
  assert.deepEqual(groupMaterials(rows, { sort: "unit", down: false }, units).map((g) => g.title), ["Unit 1: Atoms", "Unit 2: Moles", "No unit", "Rubrics and class news"]);
  assert.deepEqual(groupMaterials(rows, { sort: "kind", down: false }, units).map((g) => g.title), ["Assessments", "Practice", "Rubrics"]);
});

test("the list in words", () => {
  assert.match(viewWords(18, FIRST_VIEW, units), /^18 things in this class\./);
  assert.equal(viewWords(1, view({ show: "hidden", unit: "none" }), units), "1 thing hidden from students not in a unit");
  assert.equal(viewWords(2, view({ unit: "u2", q: "mass" }), units), "2 things in Unit 2: Moles with “mass”");
});

test("names and words", () => {
  assert.equal(shortUnit("Unit 5: Chemical Reactions"), "Unit 5");
  assert.equal(shortUnit("Chemical Reactions"), "Chemical Reactions");
  assert.equal(plainText("<p>Show &amp; tell<br>every step</p>"), "Show & tell every step");
  assert.equal(questionText("What is\n  it?"), "What is it?");
  assert.equal(questionText("x".repeat(300)).length, 158);
});
