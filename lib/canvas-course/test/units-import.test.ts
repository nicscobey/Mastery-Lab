import assert from "node:assert/strict";
import { test } from "node:test";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { needsSharing, onDay, readDates, readFrontTables, readLink, schoolYearOf, weeksBetween } from "@/lib/canvas-course/front-table";
import { keepsPage, planCourse, suggestedShift, type PlannedItem } from "@/lib/canvas-course/plan";
import { readCourse } from "@/lib/canvas-course/read-course";
import { noteText } from "@/lib/canvas-course/report";
import { itemKey, layoutOf, startsOf, tableChanges, tableUnitId, type TablePlan } from "@/lib/canvas-course/table-choice";
import { madeUpCourse, TABLE_FRONTS, tableCourse, zip } from "@/lib/canvas-course/test/made-up-course";

// U6 (docs/units-page-design.md §5): modules' text headers and links, and
// home pages that are tables, from made-up courses laid out the ways
// different teachers lay theirs out.

const TODAY = new Date("2026-12-20T12:00:00Z");
const plan = async (front: string, extra: { modules?: boolean; startAt?: string | null; frontPublished?: boolean } = {}) =>
  planCourse(readCourse(await openCourseExport(zip(tableCourse({ front, ...extra })))), { today: TODAY });
const notesIn = (items: PlannedItem[], unit: string) =>
  items
    .filter((i) => i.include && i.unit_source_id === unit && i.kind !== "unit" && i.kind !== "skill")
    .sort((a, b) => (a.table_place ?? a.place ?? 1e9) - (b.table_place ?? b.place ?? 1e9))
    .map((i) => `${i.kind === "note" ? i.content.note : i.kind}:${i.title}`);
const tableOf = (items: PlannedItem[]) => items.find((i) => i.content.table)?.content.table;
const unitsOn = (items: PlannedItem[]) => items.filter((i) => i.kind === "unit" && i.include).map((i) => i.title);
const allText = (items: PlannedItem[]) => JSON.stringify(items.filter((i) => i.kind === "note"));

// ---- Dates -------------------------------------------------------------------

test("dates are read in the forms teachers type, as days and ranges", () => {
  const day = (t: string) => {
    const r = readDates(t);
    return r && [r.start.m, r.start.d, r.end ? `${r.end.m}/${r.end.d}` : null, r.start.y];
  };
  assert.deepEqual(day("Mon 1/5"), [1, 5, null, null]);
  assert.deepEqual(day("1/5/2026"), [1, 5, null, 2026]);
  assert.deepEqual(day("1/5/26"), [1, 5, null, 2026]);
  assert.deepEqual(day("Monday, January 5"), [1, 5, null, null]);
  assert.deepEqual(day("Jan. 5th, 2026"), [1, 5, null, 2026]);
  assert.deepEqual(day("5 Jan"), [1, 5, null, null]);
  assert.deepEqual(day("2026-01-05"), [1, 5, null, 2026]);
  assert.deepEqual(day("Jan 5–9"), [1, 5, "1/9", null]);
  assert.deepEqual(day("1/12 - 1/16"), [1, 12, "1/16", null]);
  assert.deepEqual(day("Sept 29 to Oct 3"), [9, 29, "10/3", null]);
  assert.deepEqual(day("Week of Jan 19"), [1, 19, "1/23", null]);
  assert.equal(readDates("Week 3"), null);
  assert.equal(readDates("Read pages 30-35"), null);
  assert.equal(readDates("13/45"), null);
});

test("a day without a year falls in the school year (August to July); moves keep the weekday", () => {
  assert.equal(onDay({ y: null, m: 9, d: 2 }, 2025), "2025-09-02");
  assert.equal(onDay({ y: null, m: 1, d: 5 }, 2025), "2026-01-05");
  assert.equal(onDay({ y: 2024, m: 1, d: 5 }, 2025), "2024-01-05");
  assert.equal(onDay({ y: null, m: 2, d: 30 }, 2025), "2026-03-02");
  assert.equal(schoolYearOf(new Date("2026-12-20")), 2026);
  assert.equal(schoolYearOf(new Date("2026-03-01")), 2025);
  assert.equal(weeksBetween(2025, 2026) % 7, 0);
  assert.equal(weeksBetween(2025, 2026), 364);
  assert.equal(suggestedShift(2025, TODAY), 364);
  assert.equal(suggestedShift(2026, TODAY), 0);
  assert.equal(suggestedShift(null, TODAY), 0);
  // Monday stays Monday.
  const moved = new Date(Date.UTC(2026, 0, 5) + 364 * 86_400_000);
  assert.equal(moved.getUTCDay(), 1);
});

// ---- Links -------------------------------------------------------------------

test("links: course items by what they name, other sites kept, Canvas never kept; Google Docs and similar flagged", () => {
  assert.deepEqual(readLink("$WIKI_REFERENCE$/pages/day-1", "Day 1", null), { kind: "page", ref: "day-1", text: "Day 1" });
  assert.deepEqual(readLink("$CANVAS_OBJECT_REFERENCE$/quizzes/q9", "Quiz", null), { kind: "quiz", ref: "q9", text: "Quiz" });
  assert.equal(readLink("$CANVAS_OBJECT_REFERENCE$/discussion_topics/d1", "Talk", null)?.kind, "canvas");
  assert.equal(readLink("$CANVAS_COURSE_REFERENCE$/modules", "Modules", null)?.kind, "canvas");
  assert.equal(readLink("/courses/42/grades", "Grades", null)?.kind, "canvas");
  assert.equal(readLink("https://kitchen.instructure.com/courses/1", "x", null)?.kind, "canvas");
  assert.equal(readLink("https://school.example.com/courses/42/files/3", "x", "school.example.com")?.kind, "canvas");
  assert.equal(readLink("https://school.example.com/about", "x", "school.example.com")?.kind, "canvas");
  assert.equal(readLink("$IMS-CC-FILEBASE$/a.pdf", "x", null)?.kind, "file");
  assert.equal(readLink("mailto:me@example.org", "x", null), null);
  assert.deepEqual(readLink("https://example.org/a?b=1", "A", null), { kind: "web", url: "https://example.org/a?b=1", text: "A" });
  assert.equal(needsSharing("https://docs.google.com/document/d/1"), true);
  assert.equal(needsSharing("https://drive.google.com/file/d/1"), true);
  assert.equal(needsSharing("https://forms.gle/abc"), true);
  assert.equal(needsSharing("https://school-my.sharepoint.com/x"), true);
  assert.equal(needsSharing("https://www.youtube.com/watch?v=1"), false);
});

// ---- Modules -----------------------------------------------------------------

test("modules: text headers become headings and web links become links, in the module's order; indents dropped; Canvas links never come", async () => {
  const items = await plan(TABLE_FRONTS.onlyModules, { modules: true });
  assert.deepEqual(notesIn(items, "tm1"), [
    "heading:Monday", "page:Dough notes", "link:Bread video", "heading:Tuesday", "page:Rising notes", "quiz:Check-in", "link:Class notes",
  ]);
  const doc = items.find((i) => i.title === "Class notes")!;
  assert.equal(doc.content.url, "https://docs.google.com/document/d/made-up-notes/edit");
  assert.ok(doc.notes.some((n) => n.code === "needs-sharing"));
  assert.equal(noteText({ code: "needs-sharing" })!.attention, true);
  // The link into Canvas: dropped, and counted on its unit.
  assert.doesNotMatch(allText(items), /school\.example\.com|instructure|\$CANVAS/);
  const bread = items.find((i) => i.kind === "unit" && i.source_id === "tm1")!;
  assert.deepEqual(bread.notes, [{ code: "canvas-links-dropped", count: 1 }]);
  // Canvas's cloud: the unpublished module and page say so.
  assert.equal(items.find((i) => i.kind === "unit" && i.source_id === "tm2")!.published, false);
  assert.equal(items.find((i) => i.title === "Rising notes")!.published, false);
  assert.equal(items.find((i) => i.title === "Dough notes")!.published, true);
  assert.equal(items.find((i) => i.title === "Monday")!.published, true);
});

test("the Kitchen Science course: its module's text header comes over as a heading, first in its unit", async () => {
  const items = planCourse(readCourse(await openCourseExport(zip(madeUpCourse()))), { today: TODAY });
  const read = items.find((i) => i.kind === "note" && i.title === "Read first")!;
  assert.deepEqual([read.unit_source_id, read.place, read.content.note, read.include], ["mod1", 1, "heading", true]);
  assert.equal(items.find((i) => i.title === "Yeast practice")!.place, 3);
});

test("a module with only headings stays unticked; one with only a link comes over", async () => {
  const files = tableCourse({ front: TABLE_FRONTS.onlyModules, modules: true }).map((f) =>
    f.name === "course_settings/module_meta.xml"
      ? {
          ...f,
          data: String(f.data).replace(
            "</modules>",
            '<module identifier="tm3"><title>Headings only</title><items><item identifier="tm3a"><content_type>ContextModuleSubHeader</content_type><title>Soon</title></item></items></module>' +
              '<module identifier="tm4"><title>A link</title><items><item identifier="tm4a"><content_type>ExternalUrl</content_type><title>Site</title><url>https://example.org</url></item></items></module></modules>',
          ),
        }
      : f,
  );
  const items = planCourse(readCourse(await openCourseExport(zip(files))), { today: TODAY });
  assert.equal(items.find((i) => i.source_id === "tm3")!.include, false);
  assert.equal(items.find((i) => i.source_id === "tm4")!.include, true);
});

// ---- Home-page tables ----------------------------------------------------------

const BASIC_UNIT = [
  "heading:Dough", "page:Day 1", "page:Day 2", "text:Homework: Read", "link:Worksheet",
  "heading:Rising", "quiz:Check-in", "text:Homework: Grades",
  "heading:Icing", "page:Day 3", "page:Lab report", "link:Oven facts",
  "heading:Layers", "page:Day 4", "text:Homework: None",
];

test("a Date | Topic | Homework table: each row a dated heading, its words as text, its links under it, in one unit", async () => {
  const items = await plan(TABLE_FRONTS.basic);
  const t = tableOf(items)!;
  const unit = tableUnitId(t.page, 0);
  assert.deepEqual(unitsOn(items), ["Kitchen Science calendar"]);
  assert.deepEqual(
    notesIn(items, unit).sort(),
    [...BASIC_UNIT].sort(),
  );
  // In the table's order.
  const ordered = items.filter((i) => i.include && i.unit_source_id === unit).sort((a, b) => a.table_place! - b.table_place!);
  assert.deepEqual(ordered.slice(0, 3).map((i) => i.title), ["Dough", "Homework: Read", "Day 1"]);
  const dough = items.find((i) => i.kind === "note" && i.title === "Dough")!;
  assert.deepEqual([dough.content.starts_on, dough.content.ends_on], ["2026-01-05", null]);
  // The course started in August 2025: dates are that school year's; the move to this one is whole weeks.
  assert.equal(t.schoolYear, 2025);
  // The front page itself: not needed, the units hold all of it.
  const front = items.find((i) => i.content.role === "front")!;
  assert.equal(front.include, false);
  assert.equal(layoutOf(items.map((i) => ({ kind: i.kind, sourceId: i.source_id, include: i.include, unitSourceId: i.unit_source_id })), t), "units");
  // Pages in no module come along, ticked, into the table's unit.
  assert.equal(items.find((i) => i.title === "Day 1")!.include, true);
  assert.ok(items.find((i) => i.title === "Worksheet")!.notes.some((n) => n.code === "needs-sharing"));
  assert.ok(front.notes.some((n) => n.code === "table-canvas-links" && n.count === 1));
  assert.doesNotMatch(allText(items), /school\.example\.com|instructure|\$CANVAS|\$WIKI/);
});

test("the same table with its columns in another order and no header row reads the same days and items", async () => {
  const items = await plan(TABLE_FRONTS.otherOrder);
  const t = tableOf(items)!;
  const unit = tableUnitId(t.page, 0);
  assert.deepEqual(t.rows.map((r) => [r.title, r.startsOn]), [
    ["Dough", "2026-01-05"], ["Rising", "2026-01-06"], ["Icing", "2026-01-07"], ["Layers", "2026-01-08"],
  ]);
  const kinds = notesIn(items, unit).filter((n) => !n.startsWith("text:"));
  assert.deepEqual(kinds.sort(), BASIC_UNIT.filter((n) => !n.startsWith("text:") && n !== "link:Oven facts").sort());
});

test("week-level rows: a week's days as a range, its label in the heading", async () => {
  const items = await plan(TABLE_FRONTS.weeks);
  const t = tableOf(items)!;
  assert.deepEqual(t.rows.map((r) => [r.title, r.startsOn, r.endsOn]), [
    ["Week 1 · Bread", "2026-01-05", "2026-01-09"],
    ["Week 2 · Cake", "2026-01-12", "2026-01-16"],
    ["Week 3 · Lab week", "2026-01-19", "2026-01-23"],
  ]);
});

test("merged cells: a full-width bold row names a unit; a date over two rows dates both; a row with only a picture stays on the page", async () => {
  const items = await plan(TABLE_FRONTS.merged);
  const t = tableOf(items)!;
  assert.deepEqual(unitsOn(items), ["Unit 1: Bread", "Unit 2: Cake"]);
  assert.deepEqual(t.rows.filter((r) => !r.boundary).map((r) => [r.title, r.startsOn]), [
    ["Dough", "2026-01-05"], ["Rising", "2026-01-05"], ["Icing", "2026-01-13"], ["Layers", "2026-01-14"],
  ]);
  assert.equal(t.notUnderstood, 1);
  // Something stays on the page, so it's kept too ("Both").
  assert.equal(keepsPage(t), true);
  assert.equal(items.find((i) => i.content.role === "front")!.include, true);
  const cake = items.find((i) => i.kind === "unit" && i.title === "Unit 2: Cake")!;
  assert.deepEqual(notesIn(items, cake.source_id), ["heading:Icing", "page:Day 3", "quiz:Check-in", "heading:Layers", "page:Day 4"]);
});

test("several tables: each starts a unit named by its heading; a table that links to nothing stays on the page", async () => {
  const items = await plan(TABLE_FRONTS.several);
  const t = tableOf(items)!;
  assert.deepEqual(unitsOn(items), ["Bread", "Cake"]);
  assert.equal(t.unused, 1);
  assert.equal(t.files, 1);
  assert.equal(t.other, true);
  const front = items.find((i) => i.content.role === "front")!;
  assert.equal(front.include, true);
  assert.ok(front.notes.some((n) => n.code === "table-unused"));
});

test("with modules too: a change of module starts a unit, named after it; emptied modules start unticked", async () => {
  const items = await plan(TABLE_FRONTS.basic, { modules: true });
  assert.deepEqual(unitsOn(items), ["Bread unit", "Kitchen Science calendar", "Cake unit"]);
  // Bread unit keeps its links, so it still comes; Cake unit gave everything to the table.
  assert.equal(items.find((i) => i.source_id === "tm1")!.include, true);
  assert.equal(items.find((i) => i.source_id === "tm2")!.include, false);
});

test("a table with no links, and a front page that's only links to modules: nothing to turn into units", async () => {
  const none = await plan(TABLE_FRONTS.noLinks);
  assert.equal(tableOf(none), undefined);
  const front = none.find((i) => i.content.role === "front")!;
  assert.equal(front.include, true);
  assert.deepEqual(front.notes, [{ code: "table-unused", count: 1 }]);
  assert.equal(none.some((i) => i.kind === "note"), false);

  const only = await plan(TABLE_FRONTS.onlyModules);
  assert.equal(tableOf(only), undefined);
  assert.ok(only.find((i) => i.content.role === "front")!.notes.some((n) => n.code === "front-only-links"));
  assert.equal(only.find((i) => i.content.role === "front")!.include, false);
});

test("no dates of its own: the table's are read in this school year, with nothing to move", async () => {
  const items = await plan(TABLE_FRONTS.basic, { startAt: null });
  const t = tableOf(items)!;
  assert.equal(t.schoolYear, 2026);
  assert.equal(t.rows[0].startsOn, "2027-01-05");
});

test("several tables can be read straight from HTML: nested tables stay inside their cell", () => {
  const read = readFrontTables('<table><tr><td>1/5</td><td>Outer <table><tr><td>inner 1/6</td></tr></table></td></tr></table>');
  assert.equal(read.tables.length, 1);
  assert.equal(read.tables[0].rows.length, 1);
  assert.equal(read.tables[0].rows[0].dateText, "1/5");
});

// ---- The three choices ---------------------------------------------------------

const asItems = (items: PlannedItem[]) =>
  items.map((i) => ({ kind: i.kind, sourceId: i.source_id, include: i.include, unitSourceId: i.unit_source_id, note: i.content.note ?? null }));
function apply(items: ReturnType<typeof asItems>, plan: TablePlan, layout: "units" | "page" | "both", starts: Set<number>) {
  const changes = tableChanges(items, plan, layout, starts);
  return items.map((i) => {
    const c = changes.get(itemKey(i.kind, i.sourceId));
    return c ? { ...i, include: c.include, unitSourceId: c.unitSourceId } : i;
  });
}

test("Keep it as a page: the items go back to their modules, as they were; Both keeps the units and the page", async () => {
  const planned = await plan(TABLE_FRONTS.basic, { modules: true });
  const t = tableOf(planned)!;
  const page = apply(asItems(planned), t, "page", startsOf(t));
  assert.equal(layoutOf(page, t), "page");
  assert.equal(page.find((i) => i.sourceId === "tp1")!.unitSourceId, "tm1");
  assert.equal(page.find((i) => i.sourceId === "tp3")!.unitSourceId, "tm2");
  assert.equal(page.filter((i) => i.kind === "unit" && i.include).map((i) => i.sourceId).sort().join(), "tm1,tm2");
  assert.equal(page.some((i) => i.kind === "note" && /:r\d+:/.test(i.sourceId) && i.include), false);
  assert.equal(page.find((i) => i.sourceId === t.page)!.include, true);

  const both = apply(page, t, "both", startsOf(t));
  assert.equal(layoutOf(both, t), "both");
  assert.equal(both.find((i) => i.sourceId === t.page)!.include, true);
  assert.equal(both.find((i) => i.sourceId === "tp1")!.unitSourceId, tableUnitId(t.page, 0));
  assert.equal(both.find((i) => i.sourceId === "tm2")!.include, false);
});

test("Start a new unit here: that row and the ones after it move to a new unit; undoing it moves them back", async () => {
  const planned = await plan(TABLE_FRONTS.basic);
  const t = tableOf(planned)!;
  const starts = startsOf(t);
  starts.add(2);
  const split = apply(asItems(planned), t, "units", starts);
  const second = tableUnitId(t.page, 2);
  assert.equal(split.find((i) => i.kind === "unit" && i.sourceId === second)!.include, true);
  assert.equal(split.find((i) => i.sourceId === "tp3")!.unitSourceId, second);
  assert.equal(split.find((i) => i.sourceId === "tp1")!.unitSourceId, tableUnitId(t.page, 0));
  assert.equal(split.find((i) => i.kind === "note" && i.sourceId.endsWith(":r3:h"))!.unitSourceId, second);
  starts.delete(2);
  const back = apply(split, t, "units", starts);
  assert.equal(back.find((i) => i.kind === "unit" && i.sourceId === second)!.include, false);
  assert.equal(back.find((i) => i.sourceId === "tp3")!.unitSourceId, tableUnitId(t.page, 0));
  // The first row always starts one.
  assert.ok(startsOf(t, []).has(0));
});
