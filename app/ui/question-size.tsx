"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInBrowser } from "@/app/ui/local-time";
import { LARGEST, parseSize, pinchSize, sizeWords, SMALLEST, stepSize, wheelSize } from "@/lib/question-size";

// Bigger or smaller practice questions (lib/question-size.ts). The question's
// card is drawn larger and its lines wrap again, so nothing slides off the
// side the way it does with the browser's own pinch. Kept on this computer,
// since the right size depends on the screen.

const KEY = "practice.question-size";

function readSize() {
  try {
    return parseSize(window.localStorage.getItem(KEY));
  } catch {
    return 1;
  }
}

/** Safari sends a trackpad pinch as its own "gesture" events. */
type GestureEvent = UIEvent & { scale: number; clientY: number };

export function useQuestionSize({
  area,
  card,
  active,
}: {
  /** The practice area: a pinch anywhere on it counts, except over a tool window. */
  area: React.RefObject<HTMLElement | null>;
  /** What is drawn larger. */
  card: React.RefObject<HTMLElement | null>;
  /** A question is on screen. */
  active: boolean;
}) {
  const inBrowser = useInBrowser();
  const [chosen, setChosen] = useState<number | null>(null);
  const size = chosen ?? (inBrowser ? readSize() : 1);
  const live = useRef(size);
  // What was under the pointer, to keep it there as the card grows.
  const anchor = useRef<{ part: number; y: number } | null>(null);

  const change = (next: number) => {
    if (next === live.current) return;
    live.current = next;
    setChosen(next);
    try {
      window.localStorage.setItem(KEY, String(next));
    } catch {
      // Private browsing: it lasts until the page closes.
    }
  };
  const changeRef = useRef(change);
  useEffect(() => {
    live.current = size;
    changeRef.current = change;
  });

  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const el = card.current;
    if (!a || !el || !area.current) return;
    const r = el.getBoundingClientRect();
    area.current.scrollBy({ top: r.top + a.part * r.height - a.y });
  }, [size, area, card]);

  useEffect(() => {
    const el = area.current;
    if (!active || !el) return;
    // Tool windows and an opened picture sit in the area too: they keep the browser's own pinch.
    const ours = (e: Event) => !(e.target as Element | null)?.closest?.('[data-tool-window], [data-testid="tools-dock"], dialog');
    const hold = (y: number) => {
      const r = card.current?.getBoundingClientRect();
      anchor.current = r && r.height > 0 && y >= r.top && y <= r.bottom ? { part: (y - r.top) / r.height, y } : null;
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !ours(e)) return;
      e.preventDefault();
      hold(e.clientY);
      changeRef.current(wheelSize(live.current, e.deltaY, e.deltaMode));
    };
    let from: number | null = null;
    const start = (e: Event) => {
      if (!ours(e)) return;
      e.preventDefault();
      from = live.current;
    };
    const pinch = (e: Event) => {
      if (from === null) return;
      e.preventDefault();
      hold((e as GestureEvent).clientY);
      changeRef.current(pinchSize(from, (e as GestureEvent).scale));
    };
    const end = () => {
      from = null;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", start);
    el.addEventListener("gesturechange", pinch);
    el.addEventListener("gestureend", end);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", start);
      el.removeEventListener("gesturechange", pinch);
      el.removeEventListener("gestureend", end);
    };
  }, [active, area, card]);

  return { size, change };
}

/** A−, the size now (click for the normal size), A+. */
export function QuestionSizeButtons({ size, onChange }: { size: number; onChange: (size: number) => void }) {
  const button =
    "flex h-9 min-w-9 items-center justify-center px-2 font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 disabled:text-slate-400 disabled:hover:bg-white";
  return (
    <div
      role="group"
      aria-label="Question size"
      title="Or pinch on the trackpad, or hold Ctrl and scroll. Kept on this computer."
      className="inline-flex items-center divide-x divide-slate-300 overflow-hidden rounded-lg border border-slate-400 bg-white"
      data-testid="question-size"
    >
      <button type="button" className={`${button} text-xs`} aria-label="Smaller question" disabled={size <= SMALLEST} onClick={() => onChange(stepSize(size, -1))}>
        A&minus;
      </button>
      <button type="button" className={`${button} min-w-14 text-sm tabular-nums`} aria-label={`Question size ${sizeWords(size)}. Back to 100%`} onClick={() => onChange(1)} data-testid="question-size-now">
        {sizeWords(size)}
      </button>
      <button type="button" className={`${button} text-base`} aria-label="Bigger question" disabled={size >= LARGEST} onClick={() => onChange(stepSize(size, 1))}>
        A+
      </button>
    </div>
  );
}
