"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";

// Salty's dialogue panel, bottom left. His live portrait (drawn by the 3D
// canvas into the transparent slot) sits beside a card with his line, typed
// out as he says it. Next (or Enter) moves on; while he waits for the
// student to do something, the card shows the task instead. Clicking the
// portrait, or Salty in the lab, says the line again.
//
// Typing can be skipped (Next shows the whole line first), and with reduced
// motion the line appears at once. Screen readers hear each whole line.

export type SaltyPanelProps = {
  /** The line Salty is saying (null while he waits for a task). */
  text: string | null;
  /** The last thing he said, shown faded while waiting. */
  lastText: string | null;
  /** Changes with each new line or replay. */
  seq: number;
  task: string | null;
  /** Where the student is in the lab ("Getting ready", "Rough trial" …). */
  stage: string;
  finished: boolean;
  onNext: () => void;
  onReplay: () => void;
  /** Mouth opening (0…1), written while text appears. */
  voice: React.RefObject<number>;
  /** The portrait slot the 3D canvas draws into. */
  slot: React.RefObject<HTMLButtonElement | null>;
};

const CHARS_PER_SECOND = 42;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function mouthFor(ch: string | undefined) {
  if (!ch || /[\s.,;:!?—–-]/.test(ch)) return 0;
  if (/[aeiouAEIOU]/.test(ch)) return 0.75 + Math.random() * 0.25;
  if (/[mbpMBP]/.test(ch)) return 0.05;
  return 0.3 + Math.random() * 0.15;
}

/** Sets how far Salty's mouth is open (read by the 3D scene each frame). */
function speak(voice: React.RefObject<number>, open: number) {
  voice.current = open;
}

export function SaltyPanel(props: SaltyPanelProps) {
  const { text, lastText, seq, task, stage, finished, onNext, onReplay, voice, slot } = props;
  const [shown, setShown] = useState({ seq: -1, count: 0 });
  const [minimized, setMinimized] = useState(false);
  const [openedFor, setOpenedFor] = useState(seq);
  // A new line opens the panel again.
  if (openedFor !== seq) {
    setOpenedFor(seq);
    setMinimized(false);
  }
  const count = shown.seq === seq ? shown.count : 0;
  const typing = text !== null && count < text.length;

  // Type the line out, moving his mouth with it.
  useEffect(() => {
    if (text === null) return;
    const start = performance.now();
    const instant = reducedMotion();
    let raf = 0;
    const tick = () => {
      const elapsed = (performance.now() - start) / 1000;
      const n = instant ? text.length : Math.min(text.length, Math.floor(elapsed * CHARS_PER_SECOND));
      setShown((s) => (s.seq === seq && s.count >= n ? s : { seq, count: n }));
      if (instant) {
        // No typing, but he still says it: a mouth movement for the length of the line.
        const talk = elapsed < text.length / CHARS_PER_SECOND;
        speak(voice, talk ? mouthFor(text[Math.floor(elapsed * CHARS_PER_SECOND)]) : 0);
        if (talk) raf = requestAnimationFrame(tick);
        return;
      }
      speak(voice, n < text.length ? mouthFor(text[n]) : 0);
      if (n < text.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      speak(voice, 0);
    };
  }, [text, seq, voice]);

  const skip = () => {
    if (text !== null) setShown({ seq, count: text.length });
    speak(voice, 0);
  };
  const next = () => (typing ? skip() : onNext());

  // Enter moves on (unless a control has focus: it handles Enter itself).
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Taken already (Enter on an object the student has tabbed to, in the lab).
      if (e.key !== "Enter" || e.repeat || e.defaultPrevented) return;
      if ((e.target as HTMLElement).closest?.("input, select, textarea, button, a")) return;
      e.preventDefault();
      nextRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const canNext = text !== null;
  const visible = text !== null ? text.slice(0, count) : null;

  return (
    <section aria-label="Salty, your lab partner" className="pointer-events-none absolute bottom-4 left-3 z-30 flex items-end gap-3" data-testid="salty-panel">
      {/* The portrait: a hole the 3D canvas draws Salty into. */}
      <button
        ref={slot}
        type="button"
        onClick={minimized ? () => setMinimized(false) : onReplay}
        aria-label={minimized ? "Show Salty" : "Hear that again"}
        title={minimized ? "Show Salty" : "Hear that again"}
        className={`pointer-events-auto relative shrink-0 rounded-2xl shadow-xl ring-4 ring-white transition-[width,height] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500 ${minimized ? "h-20 w-[4.25rem]" : "h-32 w-28"}`}
        data-testid="salty-portrait"
      >
        <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-white shadow">Salty</span>
        {minimized && (text !== null || task) && <span className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-white" aria-hidden />}
      </button>

      {!minimized && (
        <div className="pointer-events-auto w-[23rem] max-w-[calc(100vw-10rem)] rounded-2xl bg-white p-4 shadow-xl ring-1 ring-slate-200">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">Salty</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600" data-testid="salty-stage">
              {stage}
            </span>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="ml-auto rounded-md px-1.5 text-lg leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Minimize Salty"
              title="Minimize"
            >
              –
            </button>
          </div>

          {/* The line, typed out. The full line is reserved invisibly so the card doesn't grow as it types. */}
          {visible !== null ? (
            <p className="relative mt-1.5 text-[15px] leading-snug text-slate-800" onClick={typing ? skip : undefined} data-testid="salty-line">
              <span aria-hidden className="invisible">
                {text}
              </span>
              <span aria-hidden className="absolute inset-0">
                {visible}
              </span>
            </p>
          ) : (
            lastText && <p className="mt-1.5 text-sm leading-snug text-slate-500">{lastText}</p>
          )}
          <p className="sr-only" aria-live="polite">
            {text ?? (task ? `Your turn: ${task}` : "")}
          </p>

          {task && text === null && (
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 ring-1 ring-amber-200" data-testid="salty-task">
              <span className="mt-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500" aria-hidden />
              <p className="text-sm text-amber-950">
                <span className="font-semibold">Your turn: </span>
                {task}
              </p>
            </div>
          )}

          {canNext && (
            <div className="mt-3 flex items-center justify-end gap-2">
              <span className="mr-auto text-[11px] text-slate-400">Enter ↵</span>
              <button type="button" onClick={next} className={`${primaryButtonClass} px-5`} data-testid="salty-next">
                {typing ? "Skip" : finished ? "Done" : "Next"}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
