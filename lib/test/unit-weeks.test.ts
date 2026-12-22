// Week by week (U5): a unit's entries as rows of days (lib/unit-weeks.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { hasDatedHeading, leadRowLabel, studentUnitView, unitView, weekColumn, weekRows } from "../unit-weeks";

const e = (kind: string, name: string, extra: Record<string, unknown> = {}) => ({ kind, name, ...extra });
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

test("each kind goes in its column: text in class, graded work, then read, watch, use", () => {
  assert.equal(weekColumn({ kind: "heading" }), null);
  assert.equal(weekColumn({ kind: "text" }), "inClass");
  for (const kind of ["practice", "lab", "test"]) assert.equal(weekColumn({ kind }), "work");
  for (const kind of ["resource", "link", "file"]) assert.equal(weekColumn({ kind }), "read");
  assert.equal(weekColumn({ kind: "video" }), "work", "a video with questions is work");
  assert.equal(weekColumn({ kind: "video", ungraded: true }), "read", "a video with none is to watch");
});

test("each heading starts a row; what follows it, up to the next, fills that row in order", () => {
  const rows = weekRows([
    e("heading", "Mon"),
    e("text", "Lab safety"),
    e("practice", "Moles practice"),
    e("resource", "Notes"),
    e("text", "Exit ticket"),
    e("heading", "Tue"),
    e("test", "Quiz"),
    e("video", "Intro", { ungraded: true }),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].heading?.name, "Mon");
  assert.deepEqual(names(rows[0].inClass), ["Lab safety", "Exit ticket"]);
  assert.deepEqual(names(rows[0].work), ["Moles practice"]);
  assert.deepEqual(names(rows[0].read), ["Notes"]);
  assert.equal(rows[1].heading?.name, "Tue");
  assert.deepEqual(names(rows[1].work), ["Quiz"]);
  assert.deepEqual(names(rows[1].read), ["Intro"]);
});

test("nothing disappears: what comes before the first heading gets its own row; no headings is one row", () => {
  const before = weekRows([e("practice", "Warm-up"), e("heading", "Mon"), e("lab", "Titration")]);
  assert.equal(before.length, 2);
  assert.equal(before[0].heading, null);
  assert.deepEqual(names(before[0].work), ["Warm-up"]);
  assert.equal(leadRowLabel(before), "Before the first day");

  const none = weekRows([e("practice", "A"), e("resource", "B")]);
  assert.equal(none.length, 1);
  assert.equal(none[0].heading, null);
  assert.equal(leadRowLabel(none), "The whole unit");

  assert.deepEqual(weekRows([]), []);
  // An empty day still shows (a heading with nothing under it yet).
  const empty = weekRows([e("heading", "Mon"), e("heading", "Tue")]);
  assert.equal(empty.length, 2);
  assert.equal(empty[0].work.length + empty[0].read.length + empty[0].inClass.length, 0);
});

test("dated headings, and ?view=week", () => {
  assert.equal(hasDatedHeading([{ kind: "heading", startsOn: null, endsOn: null }]), false);
  assert.equal(hasDatedHeading([{ kind: "heading", startsOn: "2027-01-04", endsOn: null }]), true);
  assert.equal(hasDatedHeading([{ kind: "text", startsOn: "2027-01-04" }]), false);
  assert.equal(unitView("week"), "week");
  assert.equal(unitView("list"), "list");
  assert.equal(unitView(undefined), "list");
  assert.equal(unitView("grid"), "list");
});

test("a student gets the class's view, and the other only where students may switch", () => {
  for (const setting of ["list", "week"] as const) {
    for (const asked of ["list", "week", null, undefined, "grid"]) {
      assert.equal(studentUnitView(setting, false, asked), setting, "no switching: the address changes nothing");
    }
    assert.equal(studentUnitView(setting, true, null), setting);
    assert.equal(studentUnitView(setting, true, "grid"), setting);
    assert.equal(studentUnitView(setting, true, "list"), "list");
    assert.equal(studentUnitView(setting, true, "week"), "week");
  }
});
