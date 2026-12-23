import assert from "node:assert/strict";
import { test } from "node:test";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { convertCanvasPage, type ImportedFile } from "@/lib/canvas-course/page-html";
import { onlyModuleLinks, planCourse, type PlannedItem } from "@/lib/canvas-course/plan";
import { readCourse } from "@/lib/canvas-course/read-course";
import { neededFiles, noteText, sizeText, type ImportItem } from "@/lib/canvas-course/report";
import { slimCourseExport } from "@/lib/canvas-course/slim";
import { madeUpCourse, zip } from "@/lib/canvas-course/test/made-up-course";

// R5 (docs/resources-design.md §6): Canvas pages, assignments, the syllabus
// and files, planned from the made-up course with its pages.

const plan = async () => planCourse(readCourse(await openCourseExport(zip(madeUpCourse({ pages: true })))));
const page = (items: PlannedItem[], title: string) => items.find((i) => i.kind === "page" && i.title === title)!;

test("pages in a module come into its unit, ticked; the rest start unticked", async () => {
  const items = await plan();
  const mixing = page(items, "Mixing");
  assert.equal(mixing.unit_source_id, "mod3");
  assert.equal(mixing.include, true);
  assert.equal(mixing.content.role, "page");
  assert.deepEqual(
    mixing.content.files!.map((f) => f.path).sort(),
    ["web_resources/Handouts/recipe.pdf", "web_resources/Uploaded Media/flask.png"],
  );
  assert.ok(mixing.content.files!.every((f) => f.bytes > 0));
  assert.equal(page(items, "Bread notes").unit_source_id, "mod1");
  // In no module: unticked, in No unit.
  const alone = page(items, "A page on its own");
  assert.deepEqual([alone.include, alone.unit_source_id], [false, null]);
});

test("the front page is pinned for the class; the syllabus fills its tab; an assignment that took hand-ins becomes one", async () => {
  const items = await plan();
  const front = page(items, "Start here");
  assert.deepEqual([front.content.role, front.include, front.unit_source_id], ["front", true, null]);
  const syllabus = items.find((i) => i.content.role === "syllabus")!;
  assert.equal(syllabus.include, true);
  assert.match(syllabus.content.html!, /Bring an apron/);
  const loaf = page(items, "Bake a loaf");
  assert.equal(loaf.content.role, "assignment");
  assert.deepEqual([loaf.target, loaf.grade!.handsIn, loaf.notes], ["hand_in", "online", []]);
});

test("a front page that's only links to the modules starts unticked", () => {
  assert.equal(onlyModuleLinks('<p><a href="$CANVAS_COURSE_REFERENCE$/modules">Modules</a></p>'), true);
  assert.equal(onlyModuleLinks('<h2>Welcome</h2><p>Read the safety rules.</p><p><a href="$CANVAS_COURSE_REFERENCE$/modules">Go</a></p>'), false);
  assert.equal(onlyModuleLinks('<p><a href="https://example.org">A site</a></p>'), false);
});

test("files nothing links to: a module's go in its unit's Files resource, the rest in a pinned Class files", async () => {
  const items = await plan();
  const handouts = items.find((i) => i.kind === "page" && i.title === "Files")!;
  assert.equal(handouts.unit_source_id, "mod2");
  assert.deepEqual(handouts.content.files!.map((f) => f.path), ["web_resources/Handouts/apron.pdf"]);
  assert.match(handouts.content.html!, /data-stemwise-card/);
  // A unit with only a handout isn't empty any more.
  assert.equal(items.find((i) => i.kind === "unit" && i.source_id === "mod2")!.include, true);
  const rest = page(items, "Class files");
  assert.deepEqual(rest.content.files!.map((f) => f.path), ["web_resources/extra/old-notes.txt"]);
  // Often hundreds of old files: unticked until the teacher wants them.
  assert.equal(rest.include, false);
  // The oven picture is a question's (P2), so it isn't listed again.
  assert.ok(!items.some((i) => i.kind === "page" && i.content.files!.some((f) => f.path === "web_resources/oven.png")));
});

test("the browser's small copy plans the same pages, with the files' real sizes", async () => {
  const whole = zip(madeUpCourse({ pages: true }));
  const small = new Uint8Array(await (await slimCourseExport(new Blob([whole]))).arrayBuffer());
  const strip = (items: PlannedItem[]) => items.filter((i) => i.kind === "page");
  assert.deepEqual(strip(planCourse(readCourse(await openCourseExport(small)))), strip(planCourse(readCourse(await openCourseExport(whole)))));
});

test("a page's text after import: its files, its links to what came over, nothing of Canvas's, nothing that runs", async () => {
  const items = await plan();
  const mixing = page(items, "Mixing");
  const stored = (id: string, name: string, mime: string): ImportedFile => ({ id, name, bytes: 1000, mime, width: mime.startsWith("image") ? 320 : null, height: mime.startsWith("image") ? 240 : null });
  const files = new Map([
    ["web_resources/Uploaded Media/flask.png", stored("11111111-1111-4111-8111-111111111111", "flask.png", "image/png")],
    ["web_resources/Handouts/recipe.pdf", stored("22222222-2222-4222-8222-222222222222", "recipe.pdf", "application/pdf")],
  ]);
  const made = new Map([
    ["resource:pg2", ["resource", "33333333-3333-4333-8333-333333333333"]],
    ["quiz:quiz4", ["practice", "44444444-4444-4444-8444-444444444444"]],
  ]);
  const slugs = new Map([["a-page-on-its-own", "pg2"]]);
  const out = convertCanvasPage(mixing.content.html!, {
    canvasHost: "school.example.com",
    file: (p) => files.get(p) ?? null,
    item: (kind, ref) => (made.get(`${kind === "quiz" ? "quiz" : "resource"}:${kind === "page" ? slugs.get(ref) : ref}`) as [string, string]) ?? null,
  });
  assert.match(out.html, /data-file-picture="11111111-1111-4111-8111-111111111111"/);
  assert.match(out.html, /22222222-2222-4222-8222-222222222222/);
  assert.match(out.html, /href="\/go\/resource\/33333333-3333-4333-8333-333333333333"/);
  assert.match(out.html, /href="\/go\/practice\/44444444-4444-4444-8444-444444444444"/);
  assert.match(out.html, /href="https:\/\/example\.org\/mixing"/);
  assert.doesNotMatch(out.html, /school\.example\.com|instructure\.com|\$IMS|\$WIKI|\$CANVAS|<script|alert/);
  assert.ok(out.notes.some((n) => n.code === "canvas-links-removed"));
});

test("every page note reads as a sentence, never with a word STEMwise doesn't use", () => {
  for (const code of ["needs-hand-in", "front-only-links", "files-missing", "links-to-missing", "canvas-links-removed", "embeds-as-links", "video-needed", "page-already-here", "syllabus-already-written", "page-text-failed"]) {
    for (const count of [1, 2]) {
      const said = noteText({ code, count });
      assert.ok(said, code);
      assert.match(said.text, /^[A-Z0-9].*[.”]$/, code);
      assert.doesNotMatch(said.text, /master|assignment\b(?! )/i, code);
    }
  }
});

test("the review's files: each once, only for ticked pages, with their size in words", () => {
  const item = (include: boolean, files: { path: string; bytes: number }[]) => ({ kind: "page", include, files }) as Pick<ImportItem, "kind" | "include" | "files">;
  const needed = neededFiles([
    item(true, [{ path: "web_resources/a.pdf", bytes: 2_000_000 }]),
    item(true, [{ path: "web_resources/a.pdf", bytes: 2_000_000 }, { path: "web_resources/b.png", bytes: 500_000 }]),
    item(false, [{ path: "web_resources/c.mp4", bytes: 90_000_000 }]),
  ]);
  assert.deepEqual(needed, { paths: ["web_resources/a.pdf", "web_resources/b.png"], bytes: 2_500_000 });
  assert.deepEqual([sizeText(1_400_000_000), sizeText(820_000_000), sizeText(12_000), sizeText(10)], ["1.4 GB", "820 MB", "12 KB", "1 KB"]);
});
