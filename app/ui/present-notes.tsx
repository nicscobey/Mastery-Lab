"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { RichContent } from "@/app/ui/rich-content";
import { blanksIn, isTitleSlide, slideName, type Slide } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// Notes made here, on the class's screen (docs/made-notes-design.md). Next
// fills in one blank at a time, then a question's answer, then goes to the
// next slide. Teaching notes are never on until the teacher asks, and say
// that the class can see them.

const BIGGEST = 44;
const SMALLEST = 18;
/** The smallest that keeps a centered line, such as an equation, on one line. Smaller than this, it wraps. */
const ONE_LINE = 28;

/** Everything Next goes through on a slide: its blanks, then a question's answer. */
const stepsOf = (s: Slide) => blanksIn(s.html) + (s.kind === "question" && s.answer ? blanksIn(s.answer) + 1 : 0);

export function PresentNotes({ title, slides, files, back }: { title: string; slides: Slide[]; files: FileMap; back: string }) {
  const [at, setAt] = useState(0);
  const [step, setStep] = useState(0);
  const [mine, setMine] = useState(false);
  const [full, setFull] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const over = at >= slides.length;
  const s = slides[Math.min(at, slides.length - 1)];
  const steps = stepsOf(s);

  const next = useCallback(() => {
    if (over) return;
    if (step < steps) setStep(step + 1);
    else {
      setAt(at + 1);
      setStep(0);
      setMine(false);
    }
  }, [over, step, steps, at]);
  const previous = useCallback(() => {
    if (step > 0 && !over) return setStep(step - 1);
    if (at === 0) return;
    // Back to a slide finds it as it was left: all filled in.
    setAt(at - 1);
    setStep(stepsOf(slides[at - 1]));
    setMine(false);
  }, [step, over, at, slides]);
  const fullScreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void page.current?.requestFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target instanceof Element ? e.target : null;
      // A button or a link that has the keyboard does its own thing.
      if ((e.key === " " || e.key === "Enter") && el?.closest("button, a, summary, input")) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) next();
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) previous();
      else if (e.key === "f" || e.key === "F") fullScreen();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [next, previous, fullScreen]);

  return (
    <div ref={page} className="present flex h-dvh flex-col bg-white text-slate-900" data-testid="present">
      <h1 className="sr-only">{title}</h1>
      {over ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center" data-testid="present-over">
          <p className="text-3xl font-bold text-navy">That’s the last slide</p>
          <p className="text-lg">Close this tab to go back to STEMwise. It asks if students get the answer key now.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" className={secondaryButtonClass} onClick={previous}>
              Back to the last slide
            </button>
            <Link href={back} className={secondaryButtonClass}>
              Go to these notes
            </Link>
          </div>
        </div>
      ) : (
        <SlideOnScreen key={s.id} slide={s} step={step} files={files} notes={title} />
      )}
      {mine && !over && (
        <aside aria-label="Teaching notes" className="max-h-[30vh] overflow-y-auto border-t-2 border-amber-300 bg-amber-50 px-6 py-3 text-base text-amber-950" data-testid="present-teaching">
          <p className="font-bold">Teaching notes. Everyone who can see this screen can read them.</p>
          <p className="whitespace-pre-line">{s.teaching}</p>
        </aside>
      )}
      <nav aria-label="Slides" className="flex flex-wrap items-center gap-2 border-t border-slate-300 bg-slate-50 px-4 py-2 text-sm">
        <button type="button" className={secondaryButtonClass} onClick={previous} disabled={at === 0 && step === 0}>
          Back
        </button>
        <button type="button" className="btn btn-main" onClick={next} disabled={over} data-testid="present-next">
          Next
        </button>
        <span className="px-1 text-slate-700" role="status" data-testid="present-where">
          {over ? "The end" : `Slide ${at + 1} of ${slides.length}`}
        </span>
        <span className="flex-1" />
        {!over && step < steps && (
          <button type="button" className={secondaryButtonClass} onClick={() => setStep(steps)}>
            Show all the words
          </button>
        )}
        {!over && s.teaching.trim() && (
          <button type="button" className={secondaryButtonClass} aria-pressed={mine} onClick={() => setMine(!mine)}>
            Teaching notes
          </button>
        )}
        <button type="button" className={`${secondaryButtonClass} max-sm:hidden`} onClick={fullScreen}>
          {full ? "Leave full screen" : "Full screen"}
        </button>
      </nav>
    </div>
  );
}

function SlideOnScreen({ slide: s, step, files, notes }: { slide: Slide; step: number; files: FileMap; notes: string }) {
  const box = useRef<HTMLDivElement>(null);
  const cover = isTitleSlide(s);
  const blanks = blanksIn(s.html);
  const answer = s.kind === "question" && s.answer && step > blanks;

  // The first `step` words to fill in are open. The answer itself takes one press before its own.
  useLayoutEffect(() => {
    const words = [...(box.current?.querySelectorAll(".fill-word") ?? [])];
    words.forEach((w, i) => {
      const place = i < blanks ? i + 1 : i + 2;
      w.classList.toggle("open", place <= step);
      w.classList.toggle("now", place === step);
      if (place <= step) w.removeAttribute("aria-hidden");
      else w.setAttribute("aria-hidden", "true");
    });
  }, [s, step, blanks, answer]);

  // As big as fits, once more when a picture arrives or the window changes.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const fits = (size: number) => {
        el.style.fontSize = `${size}px`;
        const wide = el.classList.contains("one-line") ? ".ta-center, table" : "table";
        const across = [...el.querySelectorAll(wide)].every((line) => line.scrollWidth <= line.clientWidth + 1);
        return across && el.scrollHeight <= el.clientHeight + 1;
      };
      el.classList.add("one-line");
      const oneLine = fits(ONE_LINE);
      if (!oneLine) el.classList.remove("one-line");
      let low = oneLine ? ONE_LINE : SMALLEST;
      let high = BIGGEST;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (fits(mid)) low = mid;
        else high = mid - 1;
      }
      el.style.fontSize = `${low}px`;
    };
    fit();
    // Math has letters of its own, which can come a moment later.
    void document.fonts?.ready.then(() => el.isConnected && fit());
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    el.addEventListener("load", fit, true);
    return () => {
      seen.disconnect();
      el.removeEventListener("load", fit, true);
    };
  }, [s, answer]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" role="group" aria-label={slideName(s)} data-testid="present-slide">
      {!cover && <p className="present-bar">{s.section || notes}</p>}
      <div ref={box} className={`min-h-0 flex-1 overflow-y-auto ${cover ? "present-cover" : "px-[3vw] py-[3vh] sm:px-[5vw]"}`}>
        {s.title && <h2 className={cover ? "" : "present-title"}>{s.title}</h2>}
        {cover ? (
          <div className="present-panel">
            <RichContent html={s.html} files={files} />
          </div>
        ) : (
          <RichContent html={s.html} files={files} />
        )}
        {answer && (
          <div className="present-answer" data-testid="present-answer">
            <p className="present-answer-tab">
              <span aria-hidden="true">✓ </span>Answer
            </p>
            <RichContent html={s.answer} files={files} />
          </div>
        )}
      </div>
    </div>
  );
}
