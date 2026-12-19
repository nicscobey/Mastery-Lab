// Stitching (lib/hand-in/stitch.ts): ten fixture photos become one PDF of ten
// pages, each 612 points wide, the photos put in byte for byte (no
// re-compression), turned pages turned with the page's rotation, and a page
// from a chosen PDF scaled to the same width. Also times it: the design asks
// for under 2 seconds for 10 pages.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { PAGE_WIDTH, splitPdf, stitchPages, type StitchPage } from "../stitch";

const dir = path.join(import.meta.dirname, "fixtures");
const NAMES = ["sharp-1", "sharp-2", "sharp-3", "sharp-4", "soft-1", "dim-1", "blurry-1", "blurry-2", "shaky-1", "dark-1"];
const jpg = (name: string) => new Uint8Array(fs.readFileSync(path.join(dir, `${name}.jpg`)));

test("ten photos stitch into one PDF in under 2 seconds, without re-compressing", async () => {
  const pages: StitchPage[] = NAMES.map((n, i) => ({ kind: "image", bytes: jpg(n), rotation: i === 2 ? 90 : 0 }));
  await stitchPages(pages.slice(0, 1), "warm-up");
  const started = performance.now();
  const pdf = await stitchPages(pages, "Lab sheet");
  const ms = performance.now() - started;
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 10);
  for (const [i, page] of doc.getPages().entries()) {
    assert.equal(Math.round(page.getWidth()), PAGE_WIDTH);
    assert.equal(page.getRotation().angle, i === 2 ? 90 : 0);
  }
  assert.equal(doc.getTitle(), "Lab sheet");
  // Each photo's bytes are in the PDF as they are.
  const whole = Buffer.from(pdf);
  for (const p of pages) assert.ok(whole.indexOf(Buffer.from(p.bytes)) >= 0, "a photo was re-encoded");
  const input = pages.reduce((n, p) => n + p.bytes.length, 0);
  assert.ok(pdf.length < input * 1.02 + 20_000, `PDF ${pdf.length} bytes for ${input} bytes of photos`);
  console.log(`stitch: 10 pages, ${(input / 1e6).toFixed(2)} MB of photos -> ${(pdf.length / 1e6).toFixed(2)} MB PDF in ${ms.toFixed(0)} ms`);
  assert.ok(ms < 2000, `took ${ms.toFixed(0)} ms`);
});

test("a chosen PDF is split page by page, and its pages stitch at the same width", async () => {
  const source = await PDFDocument.create();
  source.addPage([595, 842]); // A4
  source.addPage([842, 595]).setRotation({ type: "degrees", angle: 90 } as never);
  source.addPage([612, 792]);
  const { pages, total } = await splitPdf(await source.save(), 2);
  assert.equal(total, 3);
  assert.equal(pages.length, 2);
  const pdf = await stitchPages(
    [
      { kind: "pdf", bytes: pages[0], rotation: 0 },
      { kind: "image", bytes: jpg("sharp-1"), rotation: 270 },
      { kind: "pdf", bytes: pages[1], rotation: 90 },
    ],
    "Mixed",
  );
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 3);
  const [a, b, c] = doc.getPages();
  assert.equal(Math.round(a.getWidth()), PAGE_WIDTH);
  assert.equal(Math.round(a.getHeight()), Math.round((842 * PAGE_WIDTH) / 595));
  assert.equal(b.getRotation().angle, 270);
  assert.equal(Math.round(c.getWidth()), PAGE_WIDTH);
  assert.equal(c.getRotation().angle, 180);
});

test("nothing to stitch is refused", async () => {
  await assert.rejects(stitchPages([], "Empty"));
});
