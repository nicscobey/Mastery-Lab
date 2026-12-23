// A Word file turned into pages, in the student's browser before anything is
// uploaded (docs/hand-in-file-types-design.md): the file is laid out off
// screen, then each page is drawn as a picture, so the rest of the hand-in
// (order, stitching, the grader's marks) treats it like a photo. The file
// itself never leaves STEMwise. Browser only.

import { PageFileError, THUMB_LONG_SIDE } from "@/lib/hand-in/image";
import { cutPages } from "@/lib/hand-in/word-cuts";

export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const isWordFile = (f: File) => f.type === WORD_TYPE || /\.docx$/i.test(f.name);
/** Word's format from before 2007: no browser can lay it out. */
export const isOldWordFile = (f: File) => /\.doc$/i.test(f.name) || f.type === "application/msword";

export type PreparedWordPage = { photo: Blob; thumb: Blob; width: number; height: number };

/** Pixels drawn for each of the page's own (96 to the inch): sharp at the grader's largest zoom. */
const SCALE = 2;

function blank(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(width);
  c.height = Math.round(height);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new PageFileError("This browser can't prepare Word files. Try another browser.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  return { c, ctx };
}

const jpeg = (c: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("No picture."))), "image/jpeg", quality));

const px = (v: string) => Number.parseFloat(v) || 0;

/** One laid-out section as a picture that can be drawn part by part. */
async function pictureOf(section: HTMLElement, width: number, height: number): Promise<HTMLImageElement> {
  const { toSvg } = await import("html-to-image");
  // Drawn at its final size, so it stays sharp. Scaled with a transform, not the picture's viewBox:
  // Safari leaves positioned parts of the page out of a viewBox's scale, and they come out small and moved.
  const url = await toSvg(section, {
    width: width * SCALE,
    height: height * SCALE,
    skipFonts: true,
    backgroundColor: "#fff",
    style: { margin: "0", boxShadow: "none", width: `${width}px`, height: `${height}px`, transform: `scale(${SCALE})`, transformOrigin: "0 0" },
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** The file's pages, at most `room`; `more`: it had others that didn't fit. */
export async function prepareWord(file: File, room: number): Promise<{ pages: PreparedWordPage[]; more: boolean }> {
  const { renderAsync } = await import("docx-preview");
  // Off screen, and shut off from the app's own styles.
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "all: initial; position: fixed; left: -20000px; top: 0; pointer-events: none;";
  const root = host.attachShadow({ mode: "open" });
  const styles = document.createElement("div");
  const body = document.createElement("div");
  root.append(styles, body);
  document.body.append(host);
  try {
    await renderAsync(await file.arrayBuffer(), body, styles, {
      inWrapper: false,
      useBase64URL: true,
      breakPages: true,
      // Another document inside this one could run its own code.
      renderAltChunks: false,
      renderComments: false,
      renderChanges: false,
    });
    await Promise.all([...body.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
    const pages: PreparedWordPage[] = [];
    for (const section of body.querySelectorAll<HTMLElement>(":scope section")) {
      const style = getComputedStyle(section);
      // Rounded up: a part of a pixel left out would shave the last line.
      const [width, total] = [section.offsetWidth, Math.ceil(section.getBoundingClientRect().height)];
      const pageHeight = Math.min(px(style.minHeight) || total, total);
      const [top, bottom] = [px(style.paddingTop), px(style.paddingBottom)];
      if (width === 0 || total === 0) continue;
      const picture = await pictureOf(section, width, total);
      const row = (from: number, height: number) => {
        const { c, ctx } = blank(width, height);
        ctx.drawImage(picture, 0, from * SCALE, width * SCALE, height * SCALE, 0, 0, width, height);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      for (const cut of cutPages({ width, total, pageHeight, top, bottom, pixels: row })) {
        if (pages.length >= room) return { pages, more: true };
        const { c, ctx } = blank(width * SCALE, pageHeight * SCALE);
        ctx.drawImage(picture, 0, cut.from * SCALE, width * SCALE, cut.height * SCALE, 0, cut.at * SCALE, width * SCALE, cut.height * SCALE);
        const shrink = THUMB_LONG_SIDE / Math.max(c.width, c.height);
        const small = blank(c.width * shrink, c.height * shrink);
        small.ctx.drawImage(c, 0, 0, small.c.width, small.c.height);
        pages.push({ photo: await jpeg(c, 0.88), thumb: await jpeg(small.c, 0.75), width: c.width, height: c.height });
      }
    }
    if (pages.length === 0) throw new Error("No pages.");
    return { pages, more: false };
  } finally {
    host.remove();
  }
}
