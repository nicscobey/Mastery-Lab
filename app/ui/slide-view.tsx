"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { RichContent } from "@/app/ui/rich-content";
import { blanksIn, isTitleSlide, slideName, type Slide } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// A slide of notes made here, as it looks (docs/made-notes-design.md §3): full
// screen for the class, and as a picture of that on the notes' page, in the
// library and on paper. One drawing for all of them, so what a teacher sees
// while making it is what the class sees.

/** The slide a picture is of, in pixels: a computer's screen under Present's buttons. */
export const SLIDE_WIDTH = 1280;
/** And how much of it there is before Present scrolls. */
export const SLIDE_HEIGHT = 727;

const BIGGEST = 44;
const SMALLEST = 18;
/** The smallest that keeps a centered line, such as an equation, on one line. Smaller than this, it wraps. */
const ONE_LINE = 28;

/** Everything Next goes through on a slide: its blanks, then a question's answer. */
export const stepsOf = (s: Slide) => blanksIn(s.html) + (s.kind === "question" && s.answer ? blanksIn(s.answer) + 1 : 0);

/** The biggest letters that fit in a slide's page. `scale`: how much bigger or smaller than 1280 across it's drawn. */
export function fitSlide(el: HTMLElement, scale: number) {
  const [smallest, oneLineSize, biggest] = [SMALLEST, ONE_LINE, BIGGEST].map((n) => Math.round(n * scale));
  // A title being typed is as tall as its words.
  const typed = [...el.querySelectorAll("textarea")];
  const setSize = (size: number) => {
    el.style.fontSize = `${size}px`;
    for (const t of typed) {
      t.style.height = "0";
      t.style.height = `${t.scrollHeight}px`;
    }
  };
  const fits = (size: number) => {
    setSize(size);
    const wide = el.classList.contains("one-line") ? ".ta-center, table" : "table";
    const across = [...el.querySelectorAll(wide)].every((line) => line.scrollWidth <= line.clientWidth + 1);
    return across && el.scrollHeight <= el.clientHeight + 1;
  };
  el.classList.add("one-line");
  const oneLine = fits(oneLineSize);
  if (!oneLine) el.classList.remove("one-line");
  let low = oneLine ? oneLineSize : smallest;
  let high = biggest;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid - 1;
  }
  setSize(low);
}

/** How a slide's page came out: its letters and its length. */
export type Fitted = { css: string; oneLine: boolean };

/** Fits it now, and again when a picture or math's own letters arrive, or the slide's size changes. */
export function keepFitted(el: HTMLElement, fit: () => void) {
  fit();
  let here = true;
  void document.fonts?.ready.then(() => here && fit());
  const seen = new ResizeObserver(fit);
  seen.observe(el);
  el.addEventListener("load", fit, true);
  return () => {
    here = false;
    seen.disconnect();
    el.removeEventListener("load", fit, true);
  };
}

/**
 * `step`: how much of it is open. `picture`: it's drawn 1280 across, whatever
 * the screen. `onTall`: the picture shows all of a slide with more on it than a
 * screen holds, which scrolls in Present, and this hears how tall that is.
 * `up`: how far up it starts, for one sheet's part of a long slide. `like`: the
 * same slide, fitted already.
 */
export function SlideOnScreen({ slide: s, step, files, notes, picture = false, onTall, up = 0, like }: { slide: Slide; step: number; files: FileMap; notes: string; picture?: boolean; onTall?: (height: number, page: HTMLElement) => void; up?: number; like?: Fitted }) {
  const box = useRef<HTMLDivElement>(null);
  const cover = isTitleSlide(s);
  const blanks = blanksIn(s.html);
  const answer = s.kind === "question" && s.answer && step > blanks;
  const all = step >= stepsOf(s);

  // The first `step` words to fill in are open. The answer itself takes one press before its own.
  useLayoutEffect(() => {
    if (picture) return;
    const words = [...(box.current?.querySelectorAll(".fill-word") ?? [])];
    words.forEach((w, i) => {
      const place = i < blanks ? i + 1 : i + 2;
      w.classList.toggle("open", place <= step);
      w.classList.toggle("now", place === step);
      if (place <= step) w.removeAttribute("aria-hidden");
      else w.setAttribute("aria-hidden", "true");
    });
  }, [s, step, blanks, answer, picture]);

  // A bigger screen gets bigger letters, so the slide looks the same on it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (like) {
      el.style.cssText = like.css;
      el.classList.toggle("one-line", like.oneLine);
      return;
    }
    return keepFitted(el, () => {
      // Its letters are the size they are on the screen. Only then does it get longer.
      el.style.flex = el.style.height = "";
      fitSlide(el, picture ? 1 : Math.max(1, el.clientWidth / SLIDE_WIDTH));
      if (!onTall) return;
      const more = el.scrollHeight - el.clientHeight;
      if (more > 1) {
        el.style.height = `${el.scrollHeight}px`;
        el.style.flex = "none";
      }
      onTall(SLIDE_HEIGHT + (more > 1 ? more : 0), el);
    });
  }, [s, answer, picture, onTall, like]);

  const words = (html: string) => <RichContent html={html} files={files} open={picture && all} />;
  return (
    <div className="present-slide flex min-h-0 flex-1 flex-col" style={up ? { position: "relative", top: -up } : undefined} role="group" aria-label={slideName(s)} data-testid={picture ? undefined : "present-slide"}>
      {!cover && <p className="present-bar">{s.section || notes}</p>}
      <div ref={box} className={`min-h-0 flex-1 overflow-y-auto ${cover ? "present-cover" : "present-page"}`}>
        {s.title && <h2 className={cover ? "" : "present-title"}>{s.title}</h2>}
        {cover ? <div className="present-panel">{words(s.html)}</div> : words(s.html)}
        {answer && (
          <div className="present-answer" data-testid={picture ? undefined : "present-answer"}>
            <p className="present-answer-tab">
              <span aria-hidden="true">✓ </span>Answer
            </p>
            {words(s.answer)}
          </div>
        )}
      </div>
    </div>
  );
}

/** Draws what's inside, `width` across, at the size of its box. */
export function useDrawnTo(outer: RefObject<HTMLElement | null>, inner: RefObject<HTMLElement | null>, width: number, onScale?: (scale: number) => void) {
  const say = useRef(onScale);
  useEffect(() => {
    say.current = onScale;
  });
  useLayoutEffect(() => {
    const [box, drawn] = [outer.current, inner.current];
    if (!box || !drawn) return;
    const size = () => {
      const scale = box.clientWidth / width;
      if (!scale) return;
      drawn.style.transform = `scale(${scale})`;
      say.current?.(scale);
    };
    size();
    const seen = new ResizeObserver(size);
    seen.observe(box);
    return () => seen.disconnect();
  }, [outer, inner, width]);
}

/** A picture of a slide as the class sees it, with everything on it, however long. `empty`: before anything is filled in. `still`: a small one, of its first screen, with nothing to press in it. */
export const SlidePicture = memo(function SlidePicture({ slide, files, notes, empty = false, still = false }: { slide: Slide; files: FileMap; notes: string; empty?: boolean; still?: boolean }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(SLIDE_HEIGHT);
  const onTall = useCallback((height: number) => setTall(height), []);
  useDrawnTo(outer, inner, SLIDE_WIDTH);
  return (
    <>
      <div ref={outer} className="slide-picture" style={tall > SLIDE_HEIGHT ? ({ "--tall": tall } as CSSProperties) : undefined} inert={still} aria-hidden={still || undefined}>
        <div ref={inner} className="present">
          <SlideOnScreen slide={slide} step={empty ? 0 : stepsOf(slide)} files={files} notes={notes} picture onTall={still ? undefined : onTall} />
        </div>
      </div>
      {tall > SLIDE_HEIGHT && (
        <p className="slide-long" data-testid="slide-long">
          Longer than the screen. In Present, scroll down for the rest.
        </p>
      )}
    </>
  );
});
