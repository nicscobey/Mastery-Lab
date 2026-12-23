import assert from "node:assert/strict";
import { test } from "node:test";
import { openCourseExport } from "@/lib/canvas-course/archive";
import { convertCanvasPage, type PageContext } from "@/lib/canvas-course/page-html";
import { planCourse } from "@/lib/canvas-course/plan";
import { readCourse } from "@/lib/canvas-course/read-course";
import { noteWords, studioSource, studioTitle, studioVideo, studioVideosIn } from "@/lib/canvas-course/studio";
import { madeUpCourse, STUDIO_MEDIA, studioFrame, zip } from "@/lib/canvas-course/test/made-up-course";

// Canvas Studio's videos (docs/canvas-course-import-plan.md §6): found in an
// export, made into video lessons that need their video, and never linked to.

const LINK = "https://school.instructuremedia.com/embed/99998888-1111-4222-8333-444455556666";

test("a Studio address: its own, Canvas's launch around it, a quiz; nothing else", () => {
  assert.deepEqual(studioVideo("https://school.instructuremedia.com/lti/launch?custom_arc_embedding_id=12-AbCd&custom_arc_launch_type=quiz_embed"), { key: "12-AbCd", quiz: true });
  assert.deepEqual(studioVideosIn(studioFrame(STUDIO_MEDIA, "Folding")), [{ key: STUDIO_MEDIA, quiz: false, title: "Folding" }]);
  assert.deepEqual(studioVideo(LINK), { key: "99998888-1111-4222-8333-444455556666", quiz: false });
  for (const no of ["", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://instructuremedia.com.example.org/embed/12345", "https://school.instructuremedia.com/", "$CANVAS_COURSE_REFERENCE$/external_tools/retrieve?url=https%3A%2F%2Fexample.org"]) {
    assert.equal(studioVideo(no), null, no);
  }
});

test("each video once; a link beside a player isn't another video; a link alone is", () => {
  assert.equal(studioVideosIn(`<a href="${LINK}">click here</a>${studioFrame("abcd-1", "One")}${studioFrame("abcd-1", "One")}${studioFrame("abcd-2")}`).length, 2);
  assert.deepEqual(studioVideosIn(`<p><a href="${LINK}">click here</a></p>`).map((v) => v.title), [""]);
});

test("a lesson's name: Studio's title without its file ending, else the page's", () => {
  assert.equal(studioTitle({ title: "Folding batter.mp4" }, "Notes", 0, 1), "Folding batter");
  assert.equal(studioTitle({ title: "" }, "Notes", 0, 1), "Notes");
  assert.equal(studioTitle({ title: "Studio video" }, "Notes", 1, 2), "Notes, video 2");
});

const plan = async (extra = {}) => planCourse(readCourse(await openCourseExport(zip(madeUpCourse({ grades: true, studio: true, ...extra })))));

test("a Studio assignment becomes a video lesson with its unit, points and place; one in a hand-in's instructions is a lesson just before it", async () => {
  const items = await plan();
  const at = (title: string) => items.findIndex((i) => i.title === title);
  const whisk = items[at("Watch: Whisking")];
  assert.deepEqual([whisk.source_id, whisk.target, whisk.include, whisk.unit_source_id, whisk.content.video], ["as6", "video", true, "mod3", { quiz: true, points: 11 }]);
  assert.equal(whisk.grade!.points, 11);
  assert.deepEqual(whisk.notes, [{ code: "video-file-needed" }, { code: "video-questions-needed", count: 11 }]);
  const fold = items[at("Folding batter")];
  assert.deepEqual([fold.source_id, fold.target, fold.include, fold.unit_source_id, fold.content.role], [studioSource(STUDIO_MEDIA), "video", true, "mod3", "video"]);
  assert.deepEqual(fold.notes, [{ code: "video-file-needed" }]);
  assert.equal(at("Folding batter") + 1, at("Notes: Folding"));
  assert.equal(items[at("Notes: Folding")].target, "hand_in");
  assert.equal(fold.place, items[at("Notes: Folding")].place);
  // An outside tool that isn't Studio still comes as its instructions.
  assert.equal(items[at("Watch the oven")].target, "resource");
});

test("one video in two places is one lesson, and comes if either place does", async () => {
  const page = { name: "wiki_content/another.html", data: `<html><head><title>Another</title></head><body><p>${studioFrame(STUDIO_MEDIA, "Folding batter.mp4")}</p></body></html>` };
  const items = await plan({ extra: [page] });
  assert.equal(items.filter((i) => i.content.role === "video").length, 1);
  assert.equal(items.find((i) => i.content.role === "video")!.include, true);
});

test("a page's text: the player and 'click here' open the lesson, and without one nothing points into Studio", () => {
  const html = `<p>Watch (or <a href="${LINK}">click here</a>).</p><p>${studioFrame(STUDIO_MEDIA, "Folding")}</p>`;
  const id = "44444444-4444-4444-8444-444444444444";
  const ctx: PageContext = { file: () => null, item: () => null, canvasHost: null };
  const made = convertCanvasPage(html, { ...ctx, lesson: (key) => (key === STUDIO_MEDIA ? ["video", id] : null) });
  assert.equal(made.html.split(`data-item="video:${id}"`).length - 1, 2);
  assert.match(made.html, />Folding<\/a>/);
  assert.doesNotMatch(made.html, /instructuremedia|Video needed/);
  assert.deepEqual(made.notes, []);
  const none = convertCanvasPage(html, ctx);
  assert.match(none.html, /Video needed/);
  assert.doesNotMatch(none.html, /instructuremedia/);
  assert.deepEqual(none.notes.map((n) => n.code).sort(), ["canvas-links-removed", "video-needed"]);
});

test("instructions become the note to students: plain lines, with links written out", () => {
  assert.equal(
    noteWords('<p>Watch &amp; answer.&nbsp;</p><ul><li><a href="https://example.org/a?x=1&amp;y=2">Blank notes</a></li><li><a data-item="quiz:1" href="/go/quiz/1">Quiz</a></li></ul>'),
    "Watch & answer.\n- Blank notes: https://example.org/a?x=1&y=2\n- Quiz",
  );
});
