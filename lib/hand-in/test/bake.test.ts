import assert from "node:assert/strict";
import test from "node:test";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { bakeMarks, drawable, toPdf, wrap } from "@/lib/hand-in/bake";
import type { Mark } from "@/lib/grader";

const page = { width: 600, height: 800 };

test("a point as shown on the page lands in the page's own coordinates, at every turn", () => {
  // The shown top-left corner.
  assert.deepEqual(toPdf({ ...page, rotation: 0 }, { x: 0, y: 0 }), { x: 0, y: 800 });
  assert.deepEqual(toPdf({ ...page, rotation: 90 }, { x: 0, y: 0 }), { x: 0, y: 0 });
  assert.deepEqual(toPdf({ ...page, rotation: 180 }, { x: 0, y: 0 }), { x: 600, y: 0 });
  assert.deepEqual(toPdf({ ...page, rotation: 270 }, { x: 0, y: 0 }), { x: 600, y: 800 });
  // The shown top-right corner.
  assert.deepEqual(toPdf({ ...page, rotation: 0 }, { x: 1, y: 0 }), { x: 600, y: 800 });
  assert.deepEqual(toPdf({ ...page, rotation: 90 }, { x: 1, y: 0 }), { x: 0, y: 800 });
  assert.deepEqual(toPdf({ ...page, rotation: 180 }, { x: 1, y: 0 }), { x: 0, y: 0 });
  assert.deepEqual(toPdf({ ...page, rotation: 270 }, { x: 1, y: 0 }), { x: 600, y: 0 });
  assert.deepEqual(toPdf({ ...page, rotation: -90 }, { x: 1, y: 0 }), { x: 600, y: 0 });
});

test("science symbols are spelled out, anything else the standard font can't draw becomes ?; long words wrap", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  assert.equal(drawable(font, "Good ✓ — 5 g/mol ✕ 🙂"), "Good v — 5 g/mol x ?");
  assert.equal(drawable(font, "3 μm · ΔH ≤ 0 · H₂O → 2 × 10⁻³ · 25 °C · café"), "3 µm · DeltaH <= 0 · H2O -> 2 × 10^-³ · 25 °C · café");
  assert.equal(drawable(font, "line 1\r\nline 2"), "line 1\nline 2");
  const lines = wrap(font, "A short line then averyveryveryveryveryverylongwordthatcannotfit", 12, 120);
  assert.ok(lines.length >= 3);
  assert.ok(lines.every((l) => font.widthOfTextAtSize(l, 12) <= 120));
});

const marks: Mark[] = [
  { id: "1", page: 1, kind: "comment", color: "red", shape: { x: 0.3, y: 0.2 }, body: "Label the nucleus ✓", number: 1 },
  { id: "2", page: 2, kind: "highlight", color: "blue", shape: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 }, body: "", number: null },
  { id: "3", page: 2, kind: "draw", color: "green", shape: { points: [[0.1, 0.5], [0.2, 0.6], [0.3, 0.55]], width: 0.004 }, body: "", number: null },
  { id: "4", page: 1, kind: "check", color: "green", shape: { x: 0.8, y: 0.8 }, body: "", number: null },
  { id: "5", page: 1, kind: "cross", color: "red", shape: { x: 0.7, y: 0.8 }, body: "", number: null },
  { id: "6", page: 2, kind: "text", color: "blue", shape: { x: 0.5, y: 0.5 }, body: "Units?", number: null },
  { id: "7", page: 2, kind: "box", color: "red", shape: { x: 0.2, y: 0.7, w: 0.3, h: 0.1 }, body: "", number: null },
  { id: "8", page: 2, kind: "comment", color: "red", shape: { x: 0.6, y: 0.6 }, body: "", number: 2 },
  // A page the PDF doesn't have is skipped.
  { id: "9", page: 5, kind: "comment", color: "red", shape: { x: 0.6, y: 0.6 }, body: "Gone", number: 3 },
];

test("the copy keeps every page, draws the marks (turned pages too) and adds a comments page", async () => {
  const src = await PDFDocument.create();
  src.addPage([612, 792]);
  src.addPage([612, 792]).setRotation(degrees(90));
  const bytes = await src.save();
  const out = await bakeMarks(bytes, marks, {
    title: "Cell diagram",
    studentName: "Ana Lopez",
    version: 2,
    score: { total: 9, points: 10, rubric: [{ title: "Labels", score: "3 / 4, Mostly", comment: "Label the nucleus." }, { title: "Drawing", score: "— / 6", comment: "" }], gave: 7 },
    note: "Neat work.",
  });
  const back = await PDFDocument.load(out);
  assert.equal(back.getPageCount(), 3);
  assert.equal(back.getPage(1).getRotation().angle, 90);
  // The original is untouched.
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
  assert.ok(out.length > bytes.length);
});

test("a long list of comments flows onto more pages", async () => {
  const src = await PDFDocument.create();
  src.addPage([612, 792]);
  const many: Mark[] = Array.from({ length: 80 }, (_, i) => ({
    id: String(i), page: 1, kind: "comment", color: "red", shape: { x: 0.5, y: 0.5 }, body: "A comment with some words in it ".repeat(3), number: i + 1,
  }));
  const out = await bakeMarks(await src.save(), many, { title: "T", studentName: null, version: 1, score: null, note: "" });
  assert.ok((await PDFDocument.load(out)).getPageCount() >= 3);
});
