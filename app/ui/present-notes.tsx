"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { SlideOnScreen, stepsOf } from "@/app/ui/slide-view";
import type { Slide } from "@/lib/made-notes";
import type { FileMap } from "@/lib/rich-render";

// Notes made here, on the class's screen (docs/made-notes-design.md). Next
// fills in one blank at a time, then a question's answer, then goes to the
// next slide. Teaching notes are never on until the teacher asks, and say
// that the class can see them.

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
