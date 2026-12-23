"use client";

import { useEffect, useRef, useState } from "react";
import { PdfPages } from "@/app/ui/hand-in/pdf-pages";
import type { AnswerPage } from "@/lib/answer-files";

// What a student handed in with a quiz or test, read back: each page as wide
// as the column, and a link to it (or to the Word file it came from).

export function AnswerPages({ pages, who = "" }: { pages: AnswerPage[]; /** Whose, for the pictures' names. */ who?: string }) {
  if (pages.length === 0) return null;
  const files = [...new Map(pages.filter((p) => p.original?.url).map((p) => [p.original!.url, p.original!])).values()];
  return (
    <div className="space-y-2" data-testid="answer-files">
      {files.map((f) => (
        <p key={f.url} className="text-sm">
          <a href={f.url!} download={f.name} className="font-medium text-brand-700 underline">
            Download {f.name}
          </a>
        </p>
      ))}
      <ol className="space-y-3">
        {pages.map((p, i) => (
          <li key={p.id} className="overflow-hidden rounded-lg border border-slate-300 bg-slate-50" data-testid="answer-file-page">
            {!p.url ? (
              <p className="px-3 py-2 text-sm text-slate-700">Page {i + 1} didn&rsquo;t load. Reload the page.</p>
            ) : p.kind === "image" ? (
              <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`Open page ${i + 1} by itself${who && `, ${who}`}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the student's page */}
                <img src={p.url} alt={`Page ${i + 1}${who && `, ${who}`}`} loading="lazy" className="mx-auto max-h-[80vh] max-w-full object-contain" />
              </a>
            ) : (
              <WhenNear>
                <PdfPages url={p.url} pageCount={1} label={`Page ${i + 1}${who && `, ${who}`}`} />
              </WhenNear>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A class's worth of PDFs: each is fetched when it's nearly on screen. */
function WhenNear({ children }: { children: React.ReactNode }) {
  const [near, setNear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (near || !box.current) return;
    const o = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "800px" });
    o.observe(box.current);
    return () => o.disconnect();
  }, [near]);
  return near ? children : <div ref={box} className="h-96" />;
}
