import assert from "node:assert/strict";
import test from "node:test";
import { changeLine, changesText, countChanges, listChanges, readKept, rowTag, seenBy, sinceWhen, textChange, whenOpen, withEdit, wordsOf, type HeldEdit } from "../open-work";

const edit = (key: string, lines: HeldEdit["lines"]): HeldEdit => ({ key, op: "settings", value: 1, lines });

test("a field's change replaces its last one, and goes when nothing differs", () => {
  let list = withEdit([], "a", edit("a", [{ label: "A", now: "1" }]));
  list = withEdit(list, "b", edit("b", [{ label: "B", now: "1" }, { label: "B2", now: "1" }]));
  assert.equal(changesText(countChanges(list)), "3 changes");
  list = withEdit(list, "a", edit("a", [{ label: "A", now: "2" }]));
  assert.deepEqual(list.map((e) => [e.key, e.lines[0].now]), [["b", "1"], ["a", "2"]]);
  assert.equal(changesText(countChanges(withEdit(list, "b", null))), "1 change");
  assert.equal(withEdit(list, "b", edit("b", [])).length, 1);
});

test("how a field reads, before and after", () => {
  assert.deepEqual(changeLine("Note", "", "Watch it all"), { label: "Note", now: "Watch it all" });
  assert.deepEqual(changeLine("Note", "Watch it all", " "), { label: "Note", was: "Watch it all", now: "Nothing" });
  assert.equal(wordsOf("<p>5 &lt; 6 &amp; 7</p><p>Next&nbsp;line&#33;</p>"), "5 < 6 & 7 Next line!");
  assert.deepEqual(textChange("Text", "<p>a</p>", "<p>a</p>"), []);
  assert.deepEqual(textChange("Text", "<p>a</p>", "<p><strong>a</strong></p>"), [{ label: "Text", now: "Its formatting, pictures or links changed" }]);
});

test("long text shows only the part that changed", () => {
  const long = (word: string) => `<p>${"before ".repeat(80)}${word} ${"after ".repeat(80)}</p>`;
  const [line] = textChange("Instructions", long("old"), long("new"));
  assert.match(line.was!, /^….* old .*…$/);
  assert.match(line.now!, /^….* new .*…$/);
  assert.ok(line.now!.length <= 245);
});

test("a list: added, removed, a detail, and the order said once", () => {
  const q = (id: string, detail = "1 point") => ({ id, name: `Name ${id}`, detail });
  const lines = listChanges("Question", [q("a"), q("b"), q("c")], [q("c"), q("a", "2 points"), q("d")]);
  assert.deepEqual(lines, [
    { label: "Question 2: Name a", id: "a", was: "1 point", now: "2 points" },
    { label: "Question 3", id: "d", now: "Name d" },
    { label: "Question 2", was: "Name b", now: "Removed" },
    { label: "Order", now: "The questions are in a new order" },
  ]);
  const held = edit("items", lines);
  assert.deepEqual(["a", "c", "d"].map((id) => rowTag(held, id)), ["Changed", null, "New"]);
});

test("who sees it after", () => {
  assert.equal(seenBy(["Period 2"]), "Period 2 sees this now.");
  assert.equal(seenBy(["Period 2", "Period 3"]), "Periods 2 and 3 see this now.");
  assert.equal(seenBy(["Period 1", "Honors", "Period 3"]), "Period 1, Honors and Period 3 see this now.");
  assert.equal(seenBy([]), "Students see this now.");
});

test("when the kept changes are from", () => {
  const now = new Date(2026, 11, 23, 9);
  assert.equal(sinceWhen(new Date(2026, 11, 23, 1).toISOString(), now), "earlier today");
  assert.equal(sinceWhen(new Date(2026, 11, 22, 23).toISOString(), now), "yesterday");
  assert.equal(sinceWhen(new Date(2026, 11, 18, 23).toISOString(), now), "Fri, Dec 18");
});

test("kept edits that aren't edits are dropped", () => {
  const good = edit("a", [{ label: "A", now: "1" }]);
  assert.deepEqual(readKept([good, null, 3, { key: "x" }, { ...good, lines: [] }, { ...good, lines: [{ label: 3 }] }]), [good]);
  assert.deepEqual(readKept({}), []);
});

test("open once any live period has opened", () => {
  const now = Date.parse("2026-12-23T17:00:00Z");
  const past = { opensAt: "2026-12-22T17:00:00Z", archived: false };
  const later = { opensAt: "2026-12-24T17:00:00Z", archived: false };
  assert.deepEqual(whenOpen([], now), { open: false, opensAt: null });
  assert.deepEqual(whenOpen([later, past], now), { open: true, opensAt: null });
  assert.deepEqual(whenOpen([later, { ...past, archived: true }], now), { open: false, opensAt: later.opensAt });
});
