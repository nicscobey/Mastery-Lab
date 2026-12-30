"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useDrawnTo } from "@/app/ui/slide-view";
import { PAGE, paginate, type Sheet } from "@/lib/paper";

// The handout or the answer key as the sheets of paper it prints on
// (docs/made-notes-design.md §2). The page is one piece, so a student can type
// in it: what would cross the end of a sheet moves down to the next one. On
// paper all of that goes, and the browser breaks the page at the same places.

/**
 * `gap`: between two sheets, in the paper's own dots. `onPages`: how many
 * there are. `over`: something on each sheet, such as a button on a small one.
 */
export function PaperPages({ children, gap = 28, onPages, over, still = false, flat = false, look = "handout-print" }: { children: ReactNode; /** A small picture: nothing in it can be pressed. */ still?: boolean; /** Not as paper: its words as big as the page's, for a phone. What's typed in it stays. */ flat?: boolean; look?: string; gap?: number; onPages?: (count: number) => void; over?: (page: number, count: number) => ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [sheets, setSheets] = useState<Sheet[]>([{ top: 0, height: PAGE.height }]);
  const [scale, setScale] = useState(1);
  useDrawnTo(outer, inner, PAGE.width, setScale);

  const layOut = useCallback(() => {
    const page = flow.current;
    if (!page || !page.clientWidth) return;
    const pieces = [...page.querySelectorAll<HTMLElement>("[data-keep]")];
    if (flat) return pieces.forEach((p) => (p.style.marginTop = ""));
    const now = pieces.map((p) => p.style.marginTop);
    for (const p of pieces) p.style.marginTop = "";
    const drawn = page.getBoundingClientRect();
    const by = drawn.width / page.offsetWidth || 1;
    const boxes = pieces.map((p) => p.getBoundingClientRect());
    const own = pieces.map((p) => Number.parseFloat(getComputedStyle(p).marginTop) || 0);
    const { pushes, sheets: next } = paginate(
      pieces.map((p, i) => ({ top: (boxes[i].top - drawn.top) / by, height: boxes[i].height / by, withNext: p.dataset.keep === "next" })),
      drawn.height / by - PAGE.margin,
      gap,
    );
    const then = pushes.map((push, i) => (push ? `${own[i] + push}px` : ""));
    pieces.forEach((p, i) => (p.style.marginTop = then[i]));
    if (then.some((m, i) => m !== now[i]) || next.length !== 1) setSheets((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    else setSheets((was) => (was.length === 1 && was[0].height === next[0].height ? was : next));
  }, [gap, flat]);

  // After every change of what's on it, and when a picture or the letters arrive.
  useLayoutEffect(layOut);
  useLayoutEffect(() => {
    const page = flow.current;
    if (!page) return;
    const seen = new ResizeObserver(layOut);
    seen.observe(page);
    page.addEventListener("load", layOut, true);
    return () => {
      seen.disconnect();
      page.removeEventListener("load", layOut, true);
    };
  }, [layOut]);
  const count = sheets.length;
  useLayoutEffect(() => onPages?.(count), [count, onPages]);

  const end = sheets[count - 1];
  return (
    <div ref={outer} className="sheets" data-flat={flat || undefined} style={{ height: flat ? undefined : (end.top + end.height) * scale }}>
      <div ref={inner} className="sheets-in" inert={still} aria-hidden={still || undefined}>
        {sheets.map((s, i) => (
          <div key={i} className="sheet" data-place={still ? undefined : ""} style={{ top: s.top, height: s.height }} />
        ))}
        <div ref={flow} className={`sheets-flow ${flat ? "" : look}`}>
          {children}
        </div>
      </div>
      {over &&
        sheets.map((s, i) => (
          <div key={i} className="absolute inset-x-0 print:hidden" style={{ top: s.top * scale, height: s.height * scale }}>
            {over(i, count)}
          </div>
        ))}
    </div>
  );
}
