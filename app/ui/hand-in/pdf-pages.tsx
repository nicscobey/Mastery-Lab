"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfJs } from "@/lib/hand-in/image";

// A hand-in's PDF, page under page, as the teacher sees it
// (docs/hand-in-grader-calendar-design.md): PDF.js draws each page when it
// scrolls near the screen, at the width of the column. Until the first page
// is drawn, a grey page holds its place.

export function PdfPages({ url, pageCount, label }: { url: string; pageCount: number; label: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    let task: { destroy: () => Promise<void> } | null = null;
    loadPdfJs()
      .then(({ getDocument }) => {
        const loading = getDocument({ url });
        task = loading;
        return loading.promise;
      })
      .then((d) => {
        if (live) setDoc(d);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      // Next keeps a page that was left, and shows it again: a closed PDF can't be drawn, so it's let go and opened anew.
      setDoc(null);
      setFailed(false);
      if (task) void task.destroy();
    };
  }, [url]);

  if (failed) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
        The PDF didn&rsquo;t load. Check your connection, then reload the page. You can also{" "}
        <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium underline">
          open the PDF
        </a>
        .
      </p>
    );
  }
  const count = doc?.numPages ?? pageCount;
  return (
    <div role="document" aria-label={label} className="space-y-3" data-testid="pdf-pages" data-loaded={doc ? "true" : "false"}>
      {Array.from({ length: count }, (_, i) => (
        <PdfPage key={i} doc={doc} number={i + 1} />
      ))}
    </div>
  );
}

function PdfPage({ doc, number }: { doc: PDFDocumentProxy | null; number: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(number === 1);
  const [ratio, setRatio] = useState(11 / 8.5);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: "600px 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [near]);

  useEffect(() => {
    if (!doc || !near || !canvas.current || !box.current) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    void doc.getPage(number).then((page) => {
      if (cancelled || !canvas.current || !box.current) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const width = box.current.clientWidth || 600;
      const scale = (width / base.width) * Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale });
      canvas.current.width = Math.round(viewport.width);
      canvas.current.height = Math.round(viewport.height);
      task = page.render({ canvas: canvas.current, viewport, background: "#ffffff" });
      task.promise.then(
        () => {
          if (!cancelled) setDrawn(true);
        },
        () => {},
      );
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, near, number]);

  return (
    <div
      ref={box}
      className="relative w-full overflow-hidden rounded-md border border-slate-200 bg-white"
      style={{ aspectRatio: `1 / ${ratio}` }}
      data-testid="pdf-page"
      data-drawn={drawn ? "true" : "false"}
    >
      {!drawn && <div className="absolute inset-0 animate-pulse bg-slate-100" aria-hidden />}
      <canvas ref={canvas} role="img" aria-label={`Page ${number}`} className="block h-full w-full" />
    </div>
  );
}
