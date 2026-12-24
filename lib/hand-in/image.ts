// The browser's side of a hand-in page (docs/hand-in-grader-calendar-design.md,
// "Pipeline"), before anything is uploaded: the photo turned the right way
// up, cropped to the sheet of paper when one is found, shrunk to 2000 px on its long side, saved as a JPEG (which leaves the
// camera's location and other details behind), a small thumbnail, and the
// sharpness and brightness measured on a small grayscale copy. A chosen PDF
// is split into one-page PDFs, each with a thumbnail. Browser only.

import { FIND_LONG_SIDE, findPage, flatten, pageInPhoto, pageSize, withMargin, type Found, type Quad } from "@/lib/hand-in/page-finder";
import { ANALYSIS_LONG_SIDE, analysisSize, measure, PAGE_INSET, PHOTO_BRIGHTNESS, PHOTO_INSET, SHAKEN_LONG_SIDE, toGray, type PageMetrics } from "@/lib/hand-in/sharpness";

/** The long side of the photo that's uploaded. */
export const LONG_SIDE = 2000;
/** The long side of a thumbnail. */
export const THUMB_LONG_SIDE = 480;
export const JPEG_QUALITY = 0.8;

export type PreparedImage = PageMetrics & {
  kind: "image";
  photo: Blob;
  thumb: Blob;
  width: number;
  height: number;
  /** The page was found and cut out of the photo. */
  cropped: boolean;
};

export type PreparedPdfPage = {
  kind: "pdf";
  pdf: Blob;
  thumb: Blob;
  width: number;
  height: number;
};

/** A file the browser can't use, with what to do instead. */
export class PageFileError extends Error {}

export const HEIC_MESSAGE =
  "This browser can't open HEIC photos. On the iPhone, set Settings › Camera › Formats to “Most Compatible”, or send the photo as a JPEG.";

const isHeic = (f: File) => /^image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
export const isPdfFile = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export const isImageFile = (f: File) => /^image\/(jpeg|png|hei[cf])$/i.test(f.type) || /\.(jpe?g|png|hei[cf])$/i.test(f.name);

function fit(width: number, height: number, longSide: number) {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function toJpeg(c: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new PageFileError("That photo couldn't be saved. Try taking it again."))), "image/jpeg", quality),
  );
}

function draw(source: CanvasImageSource, width: number, height: number, white = false) {
  const c = canvas(width, height);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new PageFileError("This browser can't prepare photos. Try another browser.");
  if (white) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return { c, ctx };
}

/** The sharpness and brightness of a picture already on a canvas or video frame. `page`: it's the page alone, not a photo with a desk round it. `taken`: a photo, which may be shaken, not a live camera. */
export function metricsOf(source: CanvasImageSource, width: number, height: number, page = false, taken = false): PageMetrics {
  const size = analysisSize(width, height);
  const { ctx } = draw(source, size.width, size.height, true);
  const data = ctx.getImageData(0, 0, size.width, size.height).data;
  return measure(toGray(data, size.width, size.height), size.width, size.height, page ? PAGE_INSET : PHOTO_INSET, taken && Math.max(size.width, size.height) >= SHAKEN_LONG_SIDE);
}

/** Where the sheet of paper is in a camera's picture, if there is one. */
export function findPageIn(source: CanvasImageSource, width: number, height: number): Found {
  const size = fit(width, height, FIND_LONG_SIDE);
  const { ctx } = draw(source, size.width, size.height, true);
  return findPage(ctx.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
}

/** Just the page, cut out along its corners and flattened, at most `longSide` pixels long. */
export function cropToPage(source: CanvasImageSource, width: number, height: number, quad: Quad, longSide = LONG_SIDE): HTMLCanvasElement {
  const corners = withMargin(quad);
  const page = pageSize(corners, width, height, longSide);
  // The browser shrinks the picture first when the page is bigger than asked, so fine writing isn't skipped over.
  const full = pageSize(corners, width, height, Infinity);
  const scale = Math.min(1, page.height / full.height);
  const [w, h] = [Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale))];
  const pixels = draw(source, w, h, true).ctx.getImageData(0, 0, w, h).data;
  const out = canvas(page.width, page.height);
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new PageFileError("This browser can't prepare photos. Try another browser.");
  ctx.putImageData(new ImageData(flatten(pixels, w, h, corners, page.width, page.height), page.width, page.height), 0, 0);
  return out;
}

/** The sharpness and brightness of the page alone (not the room behind it), in a live picture. */
export function pageMetricsIn(source: CanvasImageSource, width: number, height: number, quad: Quad): PageMetrics {
  const c = cropToPage(source, width, height, quad, ANALYSIS_LONG_SIDE);
  return metricsOf(c, c.width, c.height, true);
}

async function decode(file: Blob, name = ""): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    if (file instanceof File ? isHeic(file) : /\.hei[cf]$/i.test(name)) throw new PageFileError(HEIC_MESSAGE);
    throw new PageFileError("That file isn't a photo this browser can open. Choose a JPG, PNG or PDF.");
  }
}

/**
 * A photo made ready to upload. `crop`: cut the page out if it can be found.
 * `page`: it's already the page alone (the computer's camera cut it out).
 */
export async function prepareImage(file: Blob, { crop = false, page = false }: { crop?: boolean; page?: boolean } = {}): Promise<PreparedImage> {
  const bitmap = await decode(file, file instanceof File ? file.name : "");
  try {
    const quad = crop ? photoPage(bitmap, bitmap.width, bitmap.height) : null;
    const size = fit(bitmap.width, bitmap.height, LONG_SIDE);
    const big = quad ? cropToPage(bitmap, bitmap.width, bitmap.height, quad) : draw(bitmap, size.width, size.height, true).c;
    const photo = await toJpeg(big, JPEG_QUALITY);
    const t = fit(big.width, big.height, THUMB_LONG_SIDE);
    const thumb = await toJpeg(draw(big, t.width, t.height, true).c, 0.75);
    const metrics = metricsOf(big, big.width, big.height, page || quad !== null, !page);
    if (!page) metrics.brightness *= PHOTO_BRIGHTNESS;
    return { kind: "image", photo, thumb, width: big.width, height: big.height, cropped: quad !== null, ...metrics };
  } finally {
    bitmap.close();
  }
}

/** The page in a phone's photo, or null to keep it whole. */
function photoPage(source: CanvasImageSource, width: number, height: number): Quad | null {
  const size = fit(width, height, FIND_LONG_SIDE);
  const { ctx } = draw(source, size.width, size.height, true);
  return pageInPhoto(ctx.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
/** PDF.js, loaded the first time it's needed (its worker from the app's own files). */
export function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  });
  return pdfjs;
}

/** A chosen PDF, page by page (at most `room` pages); `total` says how many it had. */
export async function preparePdf(file: File, room: number): Promise<{ pages: PreparedPdfPage[]; total: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { splitPdf } = await import("@/lib/hand-in/stitch");
  let split: Awaited<ReturnType<typeof splitPdf>>;
  try {
    split = await splitPdf(bytes, room);
  } catch {
    throw new PageFileError("That PDF couldn't be opened. If it has a password, save a copy without one and choose it again.");
  }
  const { getDocument } = await loadPdfJs();
  const pages: PreparedPdfPage[] = [];
  for (const one of split.pages) {
    const loading = getDocument({ data: one.slice() });
    const doc = await loading.promise;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const t = fit(base.width, base.height, THUMB_LONG_SIDE);
      const viewport = page.getViewport({ scale: t.width / base.width });
      const c = canvas(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas: c, viewport, background: "#ffffff" }).promise;
      const thumb = await toJpeg(c, 0.75);
      pages.push({ kind: "pdf", pdf: new Blob([one.slice()], { type: "application/pdf" }), thumb, width: Math.round(base.width), height: Math.round(base.height) });
    } finally {
      await loading.destroy();
    }
  }
  return { pages, total: split.total };
}
