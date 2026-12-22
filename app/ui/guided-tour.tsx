"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import type { TourStep } from "@/app/ui/tutorial-steps";
import { completeTutorial } from "@/lib/tutorial-actions";
import type { TutorialKey } from "@/lib/tutorials";

// Guided popups, one step at a time; each needs "Got it". Finishing the last
// step records the tour for the account (complete_tutorial). Render with
// key={`${tourKey}:${show}`} so "Show tutorials again" remounts it.

// Tours finished in this browser session, so a tour that remounts (the
// practice gate comes back after a voided card; visited pages are kept
// alive) doesn't start again before the server data refreshes.
const finishedThisSession = new Set<string>();

/** After "Show tutorials again". */
export function forgetFinishedTours() {
  finishedThisSession.clear();
}

const WIDTH = 320;
const GAP = 12;

/** The first visible element for a data-tour name (the menu is there twice: at the left on computers, behind the menu button on phones). */
function findTarget(name: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  // On phones the menu's links are behind the menu button, so it points there.
  return name.startsWith("nav-") ? findTarget("menu-button") : null;
}

export function GuidedTour({ tourKey, steps, show }: { tourKey: TutorialKey; steps: TourStep[]; show: boolean }) {
  const inBrowser = useInBrowser();
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(() => !show || finishedThisSession.has(tourKey));
  const [rect, setRect] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const active = inBrowser && !done && index < steps.length;
  const step = steps[index];

  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = findTarget(step.target);
        setRect(el ? el.getBoundingClientRect() : null);
      });
    };
    const el = findTarget(step.target);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "center" });
    }
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [active, step]);

  useEffect(() => {
    if (active) buttonRef.current?.focus();
  }, [active, index]);

  if (!active) return null;

  function gotIt() {
    if (index + 1 < steps.length) {
      setIndex(index + 1);
      setRect(null);
      return;
    }
    setDone(true);
    finishedThisSession.add(tourKey);
    void completeTutorial(tourKey);
  }

  const width = Math.min(WIDTH, window.innerWidth - 2 * GAP);
  let position: React.CSSProperties;
  if (!rect) {
    position = { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  } else if (rect.right < 300 && rect.right + GAP + width + GAP <= window.innerWidth) {
    // Sidebar links: to the right.
    position = { left: rect.right + GAP, top: Math.min(Math.max(GAP, rect.top - 8), window.innerHeight - 240) };
  } else {
    const left = Math.min(Math.max(GAP, rect.left), window.innerWidth - width - GAP);
    // Below the target, else above it; a target taller than the screen
    // (student Home's Homework) leaves no room for either, so the popup sits
    // at the bottom of the screen, over it, and is never off-screen.
    position =
      window.innerHeight - rect.bottom > 240
        ? { left, top: rect.bottom + GAP }
        : rect.top > 240
          ? { left, bottom: window.innerHeight - rect.top + GAP }
          : { left, bottom: GAP };
  }

  const titleId = `tour-${tourKey}-${index}`;
  return (
    <>
      {/* Blocks the page until "Got it". */}
      <div aria-hidden="true" className="fixed inset-0 z-40" />
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-40 rounded-lg ring-4 ring-gold"
          style={{
            top: rect.top - 4,
            left: rect.left - 4,
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.45)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 z-40 bg-slate-900/45" />
      )}
      <div
        role="dialog"
        aria-labelledby={titleId}
        data-testid="tour-popup"
        className="fixed z-50 rounded-xl border-[1.5px] border-navy bg-white p-4 shadow-xl"
        style={{ ...position, width }}
      >
        <p className="text-xs font-medium text-slate-500">
          {index + 1} of {steps.length}
        </p>
        <h2 id={titleId} className="mt-1 text-lg font-bold text-ink">
          {step.title}
        </h2>
        <p className="mt-1 text-sm text-slate-700">{step.body}</p>
        <div className="mt-4 flex justify-end">
          <button ref={buttonRef} type="button" onClick={gotIt} className={primaryButtonClass} data-testid="tour-got-it">
            Got it
          </button>
        </div>
      </div>
    </>
  );
}
