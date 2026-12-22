import { strict as assert } from "node:assert";
import { test } from "node:test";
import { convertCanvasPage, exportPath, filesUsedBy, type ImportedFile, type PageContext } from "../page-html";

const PIC: ImportedFile = { id: "11111111-1111-4111-8111-111111111111", name: "oven.png", bytes: 5000, mime: "image/png", width: 800, height: 600 };
const PDF: ImportedFile = { id: "22222222-2222-4222-8222-222222222222", name: "Lab sheet.pdf", bytes: 9000, mime: "application/pdf", width: null, height: null };
const MP4: ImportedFile = { id: "33333333-3333-4333-8333-333333333333", name: "demo.mp4", bytes: 90000, mime: "video/mp4", width: null, height: null };
const PAGE_ID = "44444444-4444-4444-8444-444444444444";
const QUIZ_ID = "55555555-5555-4555-8555-555555555555";

const ctx: PageContext = {
  file: (p) => ({ "web_resources/Images/oven.png": PIC, "web_resources/Lab sheet.pdf": PDF, "web_resources/Uploaded Media/demo.mp4": MP4 })[p] ?? null,
  item: (kind, ref) => (kind === "page" && ref === "bread-notes" ? ["resource", PAGE_ID] : kind === "quiz" && ref === "q1" ? ["assessment", QUIZ_ID] : null),
  canvasHost: "school.example.com",
};
const convert = (html: string) => convertCanvasPage(html, ctx);
const noteOf = (r: ReturnType<typeof convert>, code: string) => r.notes.find((n) => n.code === code)?.count ?? 0;

test("export file paths: decoded, without Canvas's query", () => {
  assert.equal(exportPath("$IMS-CC-FILEBASE$/Images/oven%20big.png?canvas_download=1"), "web_resources/Images/oven big.png");
  assert.equal(exportPath("https://example.com/x.png"), null);
  assert.deepEqual(filesUsedBy('<img src="$IMS-CC-FILEBASE$/Images/oven.png"><a href="$IMS-CC-FILEBASE$/Lab%20sheet.pdf?wrap=1">sheet</a><img src="$IMS-CC-FILEBASE$/Images/oven.png">'), [
    "web_resources/Images/oven.png",
    "web_resources/Lab sheet.pdf",
  ]);
});

test("a picture becomes the stored copy, after its paragraph, with its description and a size", () => {
  const r = convert('<p>Look: <img src="$IMS-CC-FILEBASE$/Images/oven.png" alt="An oven" width="300"> then bake.</p>');
  assert.equal(
    r.html,
    `<p>Look: then bake.</p><div data-file-picture="${PIC.id}" data-alt="An oven" data-caption="" data-size="small" data-width="800" data-height="600"></div>`,
  );
  assert.deepEqual(r.files, ["web_resources/Images/oven.png"]);
});

test("a file link keeps its words and adds the file's card; a missing file keeps the words and says so", () => {
  const r = convert('<p>Print the <a href="$IMS-CC-FILEBASE$/Lab%20sheet.pdf?canvas_download=1">lab sheet</a>.</p><p><a href="$IMS-CC-FILEBASE$/gone.pdf">old</a></p>');
  assert.match(r.html, /^<p>Print the lab sheet\.<\/p><div data-file="22222222[^"]*" data-name="Lab sheet\.pdf" data-bytes="9000" data-mime="application\/pdf"><\/div><p>old<\/p>$/);
  assert.equal(noteOf(r, "files-missing"), 1);
});

test("links to pages and quizzes become STEMwise item links; anything else into Canvas keeps only its words", () => {
  const r = convert(
    '<p><a href="$WIKI_REFERENCE$/pages/bread-notes">notes</a>, <a href="$CANVAS_OBJECT_REFERENCE$/quizzes/q1">quiz</a>, <a href="$CANVAS_OBJECT_REFERENCE$/assignments/zz">gone</a>, <a href="$CANVAS_COURSE_REFERENCE$/modules">modules</a>, <a href="https://school.example.com/courses/42/pages/x">here</a>, <a href="https://canvas.instructure.com/x">there</a>, <a href="https://www.nasa.gov/">NASA</a></p>',
  );
  assert.match(r.html, new RegExp(`<a data-item="resource:${PAGE_ID}" href="/go/resource/${PAGE_ID}">notes</a>`));
  assert.match(r.html, new RegExp(`<a data-item="assessment:${QUIZ_ID}" href="/go/assessment/${QUIZ_ID}">quiz</a>`));
  assert.match(r.html, /gone, modules, here, there, <a href="https:\/\/www\.nasa\.gov\/"[^>]*>NASA<\/a>/);
  assert.equal(noteOf(r, "links-to-missing"), 1);
  assert.equal(noteOf(r, "canvas-links-removed"), 3);
  assert.doesNotMatch(r.html, /instructure\.com|school\.example\.com|\$[A-Z_-]+\$/);
});

test("iframes: an allowlisted video embeds; Canvas's own player needs the video; another site becomes a link", () => {
  const r = convert(
    '<p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Moles"></iframe></p><p><iframe src="/media_objects_iframe/m-123" title="Lecture 1"></iframe></p><p><iframe src="https://some-site.example.org/widget" title="Widget"></iframe></p>',
  );
  assert.match(r.html, /<div data-embed="youtube" data-id="dQw4w9WgXcQ" data-title="Moles"/);
  assert.match(r.html, /<div class="box box-warning"><p><strong>Video needed:<\/strong> Lecture 1\./);
  assert.match(r.html, /<a href="https:\/\/some-site\.example\.org\/widget"[^>]*>Widget<\/a>/);
  assert.equal(noteOf(r, "video-needed"), 1);
  assert.equal(r.notes.find((n) => n.code === "video-needed")?.text, "Lecture 1");
  assert.equal(noteOf(r, "embeds-as-links"), 1);
});

test("equation pictures and MathML become math; a video file in the export becomes its card", () => {
  const r = convert(
    '<p>Use <img class="equation_image" data-equation-content="n = \\frac{m}{M}" src="/equation_images/x"> and <math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math>.</p><p><video src="$IMS-CC-FILEBASE$/Uploaded%20Media/demo.mp4"></video></p>',
  );
  assert.match(r.html, /<span data-math="n = \\frac\{m\}\{M\}"><\/span>/);
  assert.match(r.html, /<span data-math="x\^2"><\/span>/);
  assert.match(r.html, new RegExp(`<div data-file="${MP4.id}"`));
});

test("scripts, handlers and styles never come; headings, lists and tables stay", () => {
  const r = convert('<h2 style="font-family:Comic Sans">Safety</h2><ul><li onclick="x()">Goggles</li></ul><script>alert(1)</script><table><tbody><tr><td>A</td></tr></tbody></table>');
  assert.doesNotMatch(r.html, /script|onclick|Comic/);
  assert.match(r.html, /<h2>Safety<\/h2>/);
  assert.match(r.html, /<ul><li>Goggles<\/li><\/ul>/);
  assert.match(r.html, /<table>/);
});

test("a picture inside a list item or table cell isn't lost", () => {
  const r = convert('<ul><li>Step one <img src="$IMS-CC-FILEBASE$/Images/oven.png" alt="Oven"></li></ul><table><tbody><tr><td><img src="$IMS-CC-FILEBASE$/Images/oven.png" alt="Oven 2"></td></tr></tbody></table>');
  assert.equal((r.html.match(/data-file-picture=/g) ?? []).length, 2, r.html);
});
