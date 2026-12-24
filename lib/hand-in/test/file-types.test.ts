import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasFileTypes } from "../../canvas-course/plan";
import { addWorkText, cleanFileTypes, fileKindsText, fileTypesText, sameFileTypes } from "../settings";
import { cutPages } from "../word-cuts";
import { isOldWordFile, isWordFile, WORD_TYPE } from "../word";

test("types: each once in the usual order, never none, never something else", () => {
  assert.deepEqual(cleanFileTypes(["word", "photo", "word"]), ["photo", "word"]);
  assert.equal(cleanFileTypes([]), null);
  assert.equal(cleanFileTypes(["photo", "slides"]), null);
  assert.equal(cleanFileTypes("pdf"), null);
  assert.equal(sameFileTypes(["word", "pdf"], ["pdf", "word"]), true);
  assert.equal(sameFileTypes(["pdf"], ["pdf", "word"]), false);
});

test("their words, for the teacher and the student", () => {
  assert.equal(fileTypesText(["photo", "pdf", "word"]), "Photos, PDF files and Word files");
  assert.equal(fileTypesText(["word"]), "Word files");
  assert.equal(addWorkText(["photo", "pdf"]), "Take a photo of each page of your work, or choose a PDF.");
  assert.match(fileKindsText(["word"]), /Word/);
  assert.doesNotMatch(fileKindsText(["word"]), /PDF|JPG/i);
});

test("a Word file by its type or its name; the old .doc is told apart", () => {
  assert.equal(isWordFile(new File([], "x", { type: WORD_TYPE })), true);
  assert.equal(isWordFile(new File([], "Report.DOCX", { type: "" })), true);
  assert.equal(isWordFile(new File([], "report.pdf", { type: "application/pdf" })), false);
  assert.equal(isOldWordFile(new File([], "report.doc", { type: "application/msword" })), true);
  assert.equal(isOldWordFile(new File([], "report.docx", { type: "" })), false);
});

test("Canvas's file endings as types, and what's left over", () => {
  assert.deepEqual(canvasFileTypes("online_upload", ""), { types: ["photo", "pdf", "word"], left: [] });
  assert.deepEqual(canvasFileTypes("online_upload,online_url", "doc,docx,PDF"), { types: ["pdf", "word"], left: [] });
  assert.deepEqual(canvasFileTypes("online_upload", ".jpg, .png .pptx"), { types: ["photo"], left: ["pptx"] });
  assert.deepEqual(canvasFileTypes("online_upload", "pdf, docx, and png."), { types: ["photo", "pdf", "word"], left: [] });
  assert.deepEqual(canvasFileTypes("online_upload", "xlsx"), { types: null, left: ["xlsx"] });
  assert.deepEqual(canvasFileTypes("on_paper", "pdf"), { types: null, left: [] });
  assert.deepEqual(canvasFileTypes(undefined, undefined), { types: null, left: [] });
});

// A page 10 pixels wide with a line of text on every row that isn't a gap.
const text = (gap: (row: number) => boolean) => (from: number, height: number) => {
  const out = new Uint8ClampedArray(20 * height * 4).fill(255);
  for (let y = 0; y < height; y++) if (!gap(from + y)) for (let x = 0; x < 20; x++) out.set([0, 0, 0, 255], (y * 20 + x) * 4);
  return out;
};

test("a long run is cut between lines, and every row lands on exactly one page", () => {
  const cuts = cutPages({ width: 20, total: 500, pageHeight: 200, top: 20, bottom: 20, pixels: text((row) => row % 12 >= 9) });
  assert.ok(cuts.length >= 3);
  let next = 0;
  for (const [i, c] of cuts.entries()) {
    // The header's margin is on the first page, the footer's on the last.
    const [first, last] = [i === 0, i === cuts.length - 1];
    assert.equal(c.from, next);
    assert.equal(c.at, first ? 0 : 20);
    assert.ok(c.height > 0 && c.height <= 160 + (first ? 20 : 0) + (last ? 20 : 0));
    assert.ok(c.at + c.height <= 200, "fits on the page");
    next = c.from + c.height;
    if (!last) assert.ok((next - 1) % 12 >= 9, `cut at ${next} is inside a line`);
  }
  assert.equal(next, 500);
});

test("one page stays whole; a page with no gap is still cut and still ends", () => {
  assert.deepEqual(cutPages({ width: 20, total: 200, pageHeight: 200, top: 20, bottom: 20, pixels: text(() => false) }), [{ from: 0, height: 200, at: 0 }]);
  const solid = cutPages({ width: 20, total: 700, pageHeight: 200, top: 20, bottom: 20, pixels: text(() => false) });
  assert.equal(solid.reduce((n, c) => n + c.height, 0), 700);
});
