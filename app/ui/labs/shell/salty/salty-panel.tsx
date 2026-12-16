"use client";

import { useEffect, useRef, useState } from "react";

// Salty's bubble, bottom left: his name and his line, typed out as he says
// it, with a small Enter ↵ control to move on (Enter itself does too). When
// Enter would go elsewhere (a control has the focus, say the stopcock slider,
// or an object the student tabbed to), the control says "Click to continue"
// instead, and clicking it gives the keys back to the lab. The
// task is in the objective tracker (objective-tracker.tsx), not here. His
// live portrait (drawn by the 3D canvas into a transparent slot) shows only
// when 3D Salty isn't in view; when he is, the bubble is just the card.
// Clicking the portrait, ↻, or Salty in the lab says the line again.
//
// Typing can be skipped (Enter shows the whole line first), and with reduced
// motion the line appears at once. Screen readers hear each whole line, and
// the task when he's waiting for it.
//
// Laid out as a header, a body and a footer, so the body can later hold a
// question (a graded checkpoint) with its answers in the footer.

export type SaltyPanelProps = {
  /** The line Salty is saying (null while he waits for a task). */
  text: string | null;
  /** The last thing he said, shown faded while waiting. */
  lastText: string | null;
  /** Changes with each new line or replay. */
  seq: number;
  /** The student's task (said to screen readers while he waits; shown in the tracker). */
  task: string | null;
  finished: boolean;
  /** Show his portrait (3D Salty is out of view). */
  portrait: boolean;
  onNext: () => void;
  onReplay: () => void;
  /** Enter is taken by the lab itself (an object tabbed to has it). */
  enterTaken: boolean;
  /** Gives the keyboard back to the lab (after "Click to continue"). */
  onKeysBack: () => void;
  /** Mouth opening (0…1), written while text appears. */
  voice: React.RefObject<number>;
  /** The portrait slot the 3D canvas draws into. */
  slot: React.RefObject<HTMLButtonElement | null>;
};

const CHARS_PER_SECOND = 42;

/**
 * The reading box at the computer, empty: Enter there moves Salty on (with
 * a reading typed, Enter records it). At the computer the box keeps the
 * keyboard, so without this Enter could never reach him there.
 */
const emptyReadingBox = (el: Element | null) => el instanceof HTMLInputElement && el.matches("[data-enter-continues]") && el.value.trim() === "";

/** A control has the keyboard (so Enter goes to it, not to Salty); Salty's own Next button and an empty reading box don't count. */
function controlHasFocus() {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  return el instanceof HTMLElement && el.closest("input, select, textarea, button, a") !== null && !el.closest("[data-salty-next]") && !emptyReadingBox(el);
}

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
  const { text, lastText, seq, task, finished, portrait, onNext, onReplay, enterTaken, onKeysBack, voice, slot } = props;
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

  // Is the focus on a control (which takes Enter for itself)? Not counting our own button, where Enter clicks it.
  const [focusInControl, setFocusInControl] = useState(() => controlHasFocus());
  useEffect(() => {
    const check = () => setFocusInControl(controlHasFocus());
    // On focusout the focus is briefly nowhere: look again once it has landed.
    const later = () => requestAnimationFrame(check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", later);
    // Typing in (or clearing) the reading box changes where Enter goes.
    document.addEventListener("input", check);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", later);
      document.removeEventListener("input", check);
    };
  }, []);
  const enterWorks = !focusInControl && !enterTaken;

  // Enter moves on (unless a control has focus: it handles Enter itself).
  const nextRef = useRef(next);
  const talking = useRef(false);
  useEffect(() => {
    nextRef.current = next;
    talking.current = text !== null;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Taken already (Enter on an object the student has tabbed to, in the lab).
      if (e.key !== "Enter" || e.repeat || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      // The empty reading box: Enter is for Salty, if he has a line on screen (else the box says to type a reading).
      if (emptyReadingBox(target)) {
        if (!talking.current) return;
      } else if (target.closest?.("input, select, textarea, button, a")) return;
      e.preventDefault();
      nextRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const canNext = text !== null;
  const visible = text !== null ? text.slice(0, count) : null;

  const nextLabel = typing ? "Skip" : finished ? "Done" : "Next";
  const unseen = minimized && (text !== null || task) ? <span className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-white" aria-hidden /> : null;

  return (
    <section aria-label="Salty, your lab partner" className="pointer-events-none absolute bottom-4 left-3 z-30 flex items-end gap-3" data-testid="salty-panel" data-lab-overlay>
      {portrait ? (
        // The portrait: a hole the 3D canvas draws Salty into.
        <button
          ref={slot}
          type="button"
          onClick={minimized ? () => setMinimized(false) : onReplay}
          aria-label={minimized ? "Show Salty" : "Hear that again"}
          title={minimized ? "Show Salty" : "Hear that again"}
          className={`pointer-events-auto relative shrink-0 rounded-2xl shadow-xl ring-4 ring-white transition-[width,height] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500 ${minimized ? "h-20 w-[4.25rem]" : "h-28 w-24"}`}
          data-testid="salty-portrait"
        >
          <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-brand-700 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-white shadow">Salty</span>
          {unseen}
        </button>
      ) : (
        minimized && (
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="pointer-events-auto relative rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200 hover:bg-slate-50"
            data-testid="salty-show"
          >
            Salty
            {unseen}
          </button>
        )
      )}

      {!minimized && (
        <div className="pointer-events-auto w-[19rem] max-w-[calc(100vw-9rem)] rounded-2xl bg-white/95 px-4 pt-3 pb-2.5 shadow-xl ring-1 ring-slate-200" data-testid="salty-bubble">
          {/* Header */}
          <div className="flex items-center gap-1">
            <span className="text-sm font-semibold text-slate-900">Salty</span>
            <button
              type="button"
              onClick={onReplay}
              className="ml-auto rounded-md px-1.5 text-base leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Hear that again"
              title="Hear that again"
              data-testid="salty-replay"
            >
              ↻
            </button>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="rounded-md px-1.5 text-lg leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Minimize Salty"
              title="Minimize"
            >
              –
            </button>
          </div>

          {/* Body: the line, typed out. The full line is reserved invisibly so the card doesn't grow as it types. */}
          {visible !== null ? (
            <p className="relative mt-1 text-[15px] leading-snug text-slate-800" onClick={typing ? skip : undefined} data-testid="salty-line">
              <span aria-hidden className="invisible">
                {text}
              </span>
              <span aria-hidden className="absolute inset-0">
                {visible}
              </span>
            </p>
          ) : (
            lastText && <p className="mt-1 text-sm leading-snug text-slate-500">{lastText}</p>
          )}
          <p className="sr-only" aria-live="polite">
            {text ?? (task ? `Your turn: ${task}` : "")}
          </p>

          {/* Footer: moving on. */}
          {canNext && (
            <div className="mt-1 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  next();
                  // The keys go back to the lab, so Enter works for the lines after.
                  onKeysBack();
                }}
                aria-label={enterWorks ? `${nextLabel} (Enter)` : nextLabel}
                title={nextLabel}
                className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-500"
                data-salty-next
                data-testid="salty-next"
              >
                {enterWorks ? (typing ? "Skip ↵" : "Enter ↵") : typing ? "Click to skip" : "Click to continue"}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
