// Rubrics and announcements from a Canvas course.
import test from "node:test";
import assert from "node:assert/strict";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { convertCanvasPage } from "@/lib/canvas-course/page-html";
import { planCourse } from "@/lib/canvas-course/plan";
import { readCourse } from "@/lib/canvas-course/read-course";
import { countsSentence, importCounts, neededFiles, type ImportItem } from "@/lib/canvas-course/report";
import { readCanvasRubric } from "@/lib/canvas-course/rubrics";
import { slimCourseExport } from "@/lib/canvas-course/slim";
import { parseXml } from "@/lib/canvas-course/xml";
import { levelOf, rubricLine, rubricTotal } from "@/lib/rubric";
import { madeUpCourse, rubricXml, topicFiles, zip } from "./made-up-course";

const read = async (options: Parameters<typeof madeUpCourse>[0]) =>
  readCourse(await openCourseExport(new Uint8Array(await (await slimCourseExport(new Blob([zip(madeUpCourse(options))]))).arrayBuffer())));
const one = (xml: string) => readCanvasRubric(parseXml(new TextEncoder().encode(xml)));
const row = (levels: Parameters<typeof rubricXml>[2][number]["levels"], more = {}) => ({ name: "Row", levels, ...more });

test("rubrics: rows, levels, ranges and words, each one once, and the work that used them", async () => {
  const items = planCourse(await read({ grades: true, rubrics: true }));
  const rubrics = items.filter((i) => i.kind === "rubric");
  assert.deepEqual(rubrics.map((r) => [r.title, r.include, rubricLine(r.content.rubric!)]), [
    ["Crust rubric", true, "1 row · 10 points"],
    ["Food talk", true, "1 row · feedback only"],
    ["Loaf rubric", true, "3 rows · 25 points"],
  ]);
  const loaf = rubrics[2].content.rubric!;
  assert.deepEqual(loaf.rows[0], {
    title: "Crust", desc: "Look at the top.", kind: "levels", points: 10,
    levels: [
      { name: "Golden", min: 7, max: 10, desc: "Even all over" },
      { name: "Patchy", min: 1, max: 6, desc: "Some pale spots" },
      { name: "Pale", min: 0, max: 0, desc: "" },
    ],
  });
  assert.deepEqual(loaf.rows[1].levels.map((l) => [l.name, l.min, l.max]), [["Full Marks", 10, 10], ["No Marks", 0, 0]]);
  assert.equal(rubrics[0].content.rubric!.rows[0].desc, "Tap it & listen");

  const link = (title: string) => items.find((i) => i.title === title)!.grade?.rubric;
  assert.deepEqual(link("Bake a loaf"), { id: "rb1", grading: true });
  assert.deepEqual(link("Crust check"), { id: "rb2", grading: true });
  // Its rubric is a copy of the first one.
  assert.deepEqual(link("Wash up"), { id: "rb1", grading: false, hideTotal: true });
  assert.deepEqual(link("Week 1 test"), { id: "rb2", grading: false });
  assert.equal(link("Watch the oven"), undefined);
});

test("rubrics Canvas allows and STEMwise doesn't fit, or fits another way", () => {
  // Written comments: points to give, whatever ratings Canvas keeps behind them.
  const free = one(rubricXml("r", "Free", [row([["Full Marks", 5], ["No Marks", 0]])], "<free_form_criterion_comments>true</free_form_criterion_comments>"));
  assert.deepEqual(free.rubric!.rows.map((r) => [r.kind, r.points]), [["points", 5]]);
  // One rating isn't a choice.
  const single = one(rubricXml("r", "Single", [row([["Done", 4, "All of it"]])])).rubric!.rows[0];
  assert.deepEqual([single.kind, single.points, single.desc], ["points", 4, "Done: All of it"]);
  // Rows that don't count keep their levels as words.
  const mixed = one(rubricXml("r", "Mixed", [row([["A", 3], ["B", 0]]), row([["Yes", 0], ["No", 0]]), row([["Met", 4], ["Not", 0]], { extra: "<ignore_for_scoring>true</ignore_for_scoring>" })]));
  assert.deepEqual(mixed.rubric!.rows.map((r) => [r.kind, r.points, r.desc]), [["levels", 3, ""], ["note", 0, "Yes\nNo"], ["note", 0, "Met\nNot"]]);
  assert.deepEqual(mixed.notes, [{ code: "rubric-rows-uncounted", count: 2 }]);
  // Levels out of order, lowest shown first, and too many of them: the lowest always stays.
  const many = one(rubricXml("r", "Many", [row(Array.from({ length: 11 }, (_, i) => [`L${i}`, i] as [string, number]))], "<rating_order>ascending</rating_order>"));
  assert.equal(many.rubric!.order, "low");
  assert.deepEqual(many.rubric!.rows[0].levels.map((l) => l.max), [10, 9, 8, 7, 6, 5, 4, 0]);
  assert.deepEqual(many.notes, [{ code: "rubric-levels-left", count: 3 }]);
  // Long names keep their words underneath; long descriptions are cut and said.
  const long = one(rubricXml("r", "Long", [{ name: "N".repeat(300), about: "d".repeat(2000), levels: [["x".repeat(90), 2, "more"], ["", 0]] }]));
  assert.equal(long.rubric!.rows[0].title.length, 200);
  assert.equal(long.rubric!.rows[0].desc.length, 1000);
  assert.equal(long.rubric!.rows[0].levels[0].name.length, 60);
  assert.equal(long.rubric!.rows[0].levels[0].desc, `${"x".repeat(90)}\nmore`);
  assert.deepEqual(long.notes, [{ code: "rubric-text-cut", count: 1 }]);
  // More rows than fit, no rows, and more points than fit.
  assert.deepEqual(one(rubricXml("r", "Rows", Array.from({ length: 23 }, () => row([["A", 1], ["B", 0]])))).notes, [{ code: "rubric-rows-left", count: 3 }]);
  assert.deepEqual(one(rubricXml("r", "Empty", [])), { title: "Empty", rubric: null, notes: [{ code: "rubric-empty" }] });
  assert.deepEqual(one(rubricXml("r", "Huge", [row([["A", 5000], ["B", 0]])])).notes, [{ code: "rubric-too-big" }]);
  // Ranges with halves never share a number, and any score lands on a level.
  const halves = one(rubricXml("r", "Halves", [row([["A", 2.5], ["B", 1.5], ["C", 0.5]], { range: true })])).rubric!;
  assert.deepEqual(halves.rows[0].levels.map((l) => [l.min, l.max]), [[1.51, 2.5], [0.51, 1.5], [0, 0.5]]);
  assert.equal(levelOf(halves.rows[0], 2), 0);
  assert.equal(rubricTotal(halves), 2.5);
});

test("a rubric whose points were hidden wherever it was used is for feedback; one the file doesn't have is said", async () => {
  const course = await read({ grades: true, rubrics: true });
  for (const d of course.docs) if (d.grade?.rubric) d.grade.rubric.hidePoints = true;
  course.quizzes.find((q) => q.title === "Week 1 test")!.grade!.rubric = { id: "gone", grading: true };
  const items = planCourse(course);
  assert.deepEqual(items.filter((i) => i.kind === "rubric").map((r) => r.content.rubric!.scoring), ["feedback", "feedback", "feedback"]);
  const quiz = items.find((i) => i.title === "Week 1 test")!;
  assert.equal(quiz.grade!.rubric, undefined);
  assert.ok(quiz.notes.some((n) => n.code === "rubric-not-in-file"));
});

test("announcements: newest first, unticked, with their pictures and files; discussions stay behind", async () => {
  const course = await read({ pages: true, news: true });
  assert.equal(course.counts.discussions, 1);
  const items = planCourse(course);
  const news = items.filter((i) => i.kind === "news");
  assert.deepEqual(news.map((n) => [n.title, n.include, n.content.text]), [
    ["Bring an apron & goggles", false, "Tomorrow is lab day."],
    ["Welcome to the kitchen", false, "Read Mixing before Monday. Your grades are up."],
  ]);
  assert.deepEqual(news[1].content.files!.map((f) => f.path), ["web_resources/Uploaded Media/flask.png", "web_resources/Handouts/recipe.pdf"]);

  const rows = news.map((n) => ({ ...n, files: n.content.files })) as unknown as ImportItem[];
  assert.deepEqual(neededFiles(rows).paths, []);
  assert.equal(neededFiles(rows.map((r) => ({ ...r, include: true }))).paths.length, 2);
  assert.equal(countsSentence(importCounts(rows.map((r) => ({ ...r, include: true })))), "2 class news drafts");

  const made = convertCanvasPage(news[1].content.html!, {
    canvasHost: "school.example.com", item: () => null,
    file: (path) => ({ id: "11111111-1111-4111-8111-111111111111", name: path.split("/").pop()!, bytes: 5, mime: "application/pdf", width: null, height: null }),
  });
  assert.doesNotMatch(made.html, /script|\$|href="http/);
  assert.match(made.html, /data-file-picture=[\s\S]*data-file=/);
  assert.deepEqual(made.notes.map((n) => n.code).sort(), ["canvas-links-removed", "links-to-missing"]);
});

test("an announcement with no words, no title or a very long one still comes", async () => {
  const course = await read({ extra: [...topicFiles("x1", "", ""), ...topicFiles("x2", "T".repeat(250), "<p>Hi</p>")] });
  const news = planCourse(course).filter((i) => i.kind === "news");
  assert.deepEqual(news.map((n) => [n.title.length, n.notes.map((x) => x.code)]).sort((a, b) => Number(a[0]) - Number(b[0])), [["Announcement".length, []], [120, ["news-title-cut"]]]);
});
