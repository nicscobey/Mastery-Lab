"use client";

import type { PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
import { loadPdfJs } from "@/lib/hand-in/image";

// The grader's PDFs, kept open by version (docs/review/grader.md, speed):
// the next student's PDF is opened and its first page drawn ahead of time,
// so switching shows it at once. At most a few stay open.

type Entry = { url: string; doc: Promise<PDFDocumentProxy>; destroy: () => void; first: Map<number, Promise<HTMLCanvasElement>> };
const open = new Map<string, Entry>();
const KEEP = 4;

let ready: Promise<PDFWorker> | null = null;

/** Gets PDF.js and its worker ready before there's a PDF to open, for a page that is about to show one. */
export function warmPdf() {
  ready ??= loadPdfJs().then(({ PDFWorker }) => new PDFWorker());
  // openPdf tries again, and says so when it fails.
  ready.catch(() => (ready = null));
}

/** The PDF for a version, opened once. */
export function openPdf(key: string, url: string): Promise<PDFDocumentProxy> {
  const had = open.get(key);
  if (had && had.url === url) {
    // Most recently used last.
    open.delete(key);
    open.set(key, had);
    return had.doc;
  }
  let destroy = () => {};
  // The first PDF takes the worker that is waiting; the others start their own.
  const waiting = ready;
  ready = null;
  const doc = Promise.all([loadPdfJs(), waiting]).then(([{ getDocument }, worker]) => {
    const task = getDocument({ url, ...(worker && { worker }) });
    // PDF.js leaves a worker it was given running.
    destroy = () => void task.destroy().finally(() => worker?.destroy());
    return task.promise;
  });
  doc.catch(() => open.delete(key));
  open.set(key, { url, doc, destroy: () => destroy(), first: new Map() });
  while (open.size > KEEP) {
    const [oldest, entry] = open.entries().next().value as [string, Entry];
    entry.destroy();
    open.delete(oldest);
  }
  return doc;
}

/** Draws a page into a canvas at a width in CSS pixels (and the screen's pixel density, at most 2). */
export async function drawPage(doc: PDFDocumentProxy, number: number, canvas: HTMLCanvasElement, cssWidth: number) {
  const page = await doc.getPage(number);
  const base = page.getViewport({ scale: 1 });
  const scale = (cssWidth / base.width) * Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const task = page.render({ canvas, viewport, background: "#ffffff" });
  await task.promise;
  return { ratio: base.height / base.width };
}

/** Page 1 drawn ahead of time at a width (for the next student). */
export function firstPage(key: string, url: string, cssWidth: number): Promise<HTMLCanvasElement> {
  const doc = openPdf(key, url);
  const entry = open.get(key)!;
  const width = Math.round(cssWidth);
  const had = entry.first.get(width);
  if (had) return had;
  const made = doc.then(async (d) => {
    const c = document.createElement("canvas");
    await drawPage(d, 1, c, width);
    return c;
  });
  made.catch(() => entry.first.delete(width));
  entry.first.set(width, made);
  return made;
}

/** Page 1 already drawn at this width, if it is (no waiting). */
export function readyFirstPage(key: string, cssWidth: number): Promise<HTMLCanvasElement> | null {
  return open.get(key)?.first.get(Math.round(cssWidth)) ?? null;
}

/** A page's height over its width, from the PDF. */
export async function pageRatio(doc: PDFDocumentProxy, number: number): Promise<number> {
  const page = await doc.getPage(number);
  const base = page.getViewport({ scale: 1 });
  return base.height / base.width;
}
