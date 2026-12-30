"use client";

import { useCallback, useRef, useState, type CSSProperties } from "react";
import { SLIDE_HEIGHT, SLIDE_WIDTH, SlideOnScreen, stepsOf, useDrawnTo } from "@/app/ui/slide-view";
import type { Slide } from "@/lib/made-notes";
import { cutSlide, type Line } from "@/lib/paper";
import type { FileMap } from "@/lib/rich-render";

// A slide on paper (docs/made-notes-design.md §4): the picture of it, always
// as wide as the sheet, so its letters are never smaller than another slide's.
// One longer than a sheet goes on as many as it takes, cut between its lines.

type Part = { top: number; height: number };
const WHOLE: Part[] = [{ top: 0, height: SLIDE_HEIGHT }];
/** The most of a slide on one sheet: 920 of its 960 dots, with room for the slide's number. A sheet is 720 across. */
const MOST = (920 * SLIDE_WIDTH) / 720;

/** Every line of words, picture and row of a table on a slide, from the slide's top. */
function linesOf(page: HTMLElement): Line[] {
  const slide = page.parentElement!.getBoundingClientRect();
  const by = slide.width / SLIDE_WIDTH || 1;
  const boxes = [...page.querySelectorAll("img, svg, tr, .katex, .fill-word, .present-title, .present-answer-tab")].map((e) => e.getBoundingClientRect());
  const words = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    // Math is kept whole above.
    if (!n.textContent!.trim() || n.parentElement!.closest(".katex")) continue;
    range.selectNodeContents(n);
    boxes.push(...range.getClientRects());
  }
  return boxes.filter((b) => b.height > 0).map((b) => ({ top: (b.top - slide.top) / by, bottom: (b.bottom - slide.top) / by + 1 }));
}

export function PrintedSlide({ slide, files, notes, place, count }: { slide: Slide; files: FileMap; notes: string; place: number; count: number }) {
  const [parts, setParts] = useState(WHOLE);
  const onTall = useCallback((tall: number, page: HTMLElement) => {
    const next = cutSlide(tall > MOST ? linesOf(page) : [], tall, MOST);
    setParts((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, []);
  return parts.map((part, i) => (
    // A screen reader hears the slide once: the first part has all its words.
    <div key={i} className="printed-slide" data-keep="row" data-testid={i ? "printed-slide-more" : "printed-slide"} aria-hidden={i > 0 || undefined}>
      <PartOfSlide slide={slide} files={files} notes={notes} part={part} onTall={i ? undefined : onTall} />
      <p className="mt-1 text-right text-sm">
        {place} of {count}
        {parts.length > 1 && `, page ${i + 1} of ${parts.length}`}
      </p>
    </div>
  ));
}

const nothing = () => {};
function PartOfSlide({ slide, files, notes, part, onTall = nothing }: { slide: Slide; files: FileMap; notes: string; part: Part; onTall?: (tall: number, page: HTMLElement) => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useDrawnTo(outer, inner, SLIDE_WIDTH);
  return (
    <div ref={outer} className="slide-picture" style={{ "--tall": part.height } as CSSProperties}>
      <div ref={inner} className="present">
        <SlideOnScreen slide={slide} step={stepsOf(slide)} files={files} notes={notes} picture onTall={onTall} up={part.top} />
      </div>
    </div>
  );
}
