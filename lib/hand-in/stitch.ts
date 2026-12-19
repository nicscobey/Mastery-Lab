import { degrees, PDFDocument } from "pdf-lib";

// Stitching a hand-in's pages into one PDF (docs/hand-in-grader-calendar-design.md,
// "Pipeline"): every photo is put in as it is (the JPEG's bytes, never
// re-compressed), each page the same width, and a turned page is turned with
// the page's rotation, not by redrawing it. A page from a chosen PDF is copied
// across as it is and scaled to the same width.

/** Every page is this wide (US Letter's width, in points). */
export const PAGE_WIDTH = 612;

export type StitchPage = {
  kind: "image" | "pdf";
  /** A JPEG, or a one-page PDF. */
  bytes: Uint8Array;
  /** Quarter turns the student chose: 0, 90, 180 or 270. */
  rotation: number;
};

export async function stitchPages(pages: StitchPage[], title: string): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("No pages to stitch.");
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("STEMwise");
  doc.setProducer("STEMwise");
  for (const p of pages) {
    if (p.kind === "image") {
      const image = await doc.embedJpg(p.bytes);
      const height = (PAGE_WIDTH * image.height) / image.width;
      const page = doc.addPage([PAGE_WIDTH, height]);
      page.drawImage(image, { x: 0, y: 0, width: PAGE_WIDTH, height });
      if (p.rotation) page.setRotation(degrees(p.rotation));
    } else {
      const source = await PDFDocument.load(p.bytes, { ignoreEncryption: true });
      if (source.getPageCount() < 1) throw new Error("A PDF page is empty.");
      const [page] = await doc.copyPages(source, [0]);
      doc.addPage(page);
      const { width } = page.getSize();
      if (width > 0 && Math.abs(width - PAGE_WIDTH) > 0.5) page.scale(PAGE_WIDTH / width, PAGE_WIDTH / width);
      const turned = (page.getRotation().angle + p.rotation) % 360;
      if (turned) page.setRotation(degrees(turned));
    }
  }
  return doc.save({ useObjectStreams: true });
}

/** Splits a chosen PDF into one-page PDFs (in the browser, before upload), at most `max`. */
export async function splitPdf(bytes: Uint8Array, max: number): Promise<{ pages: Uint8Array[]; total: number }> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = source.getPageCount();
  const pages: Uint8Array[] = [];
  for (let i = 0; i < Math.min(total, max); i++) {
    const one = await PDFDocument.create();
    const [page] = await one.copyPages(source, [i]);
    one.addPage(page);
    pages.push(await one.save({ useObjectStreams: true }));
  }
  return { pages, total };
}
