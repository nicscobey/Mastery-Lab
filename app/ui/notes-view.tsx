"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { OverPage } from "@/app/ui/over-page";

// Looking through notes (docs/made-notes-design.md §1): every slide or page
// at its real size, one under another, with small pictures of them at the
// left, and a bar that stays put. Scrolling, the arrow keys and the large
// arrows all move through the same places. On the notes' page and in the
// library.

/** Space between the bar and what's under it. */
const AIR = 16;

export type Places = {
  at: number;
  /** `now`: at once, without the slide gliding there. */
  goTo: (place: number, now?: boolean) => void;
  restart: () => void;
  /** Before it moves by a key, an arrow or a small picture. */
  onMove?: () => void;
  bar: RefObject<HTMLDivElement | null>;
  body: RefObject<HTMLDivElement | null>;
};

/** Where in the page the teacher is, among everything in `body` marked `data-place`. */
export function usePlaces(onMove?: () => void): Places {
  const bar = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [want, setWant] = useState<{ place: number; now: boolean } | null>(null);
  const went = useRef(want);
  /** Where a move is going, so pressing again meanwhile counts from there. */
  const aim = useRef<number | null>(null);
  const still = useRef<number | undefined>(undefined);
  const places = useCallback(() => [...(body.current?.querySelectorAll<HTMLElement>("[data-place]") ?? [])], []);

  /** Goes to a place, under the bar, unless it's there. A slide drawn on the way can be longer than the space kept for it. */
  const land = useCallback(
    (place: number, behavior: ScrollBehavior) => {
      const el = places()[place];
      if (!el) return false;
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const top = Math.max(0, Math.min(end, el.getBoundingClientRect().top + window.scrollY - (bar.current?.offsetHeight ?? 0) - AIR));
      if (Math.abs(top - window.scrollY) < 2) return false;
      window.scrollTo({ top, behavior });
      return true;
    },
    [places],
  );
  /** Once the page is still: a last step to the place if it isn't there, and the page follows the scrolling again. */
  const settle = useCallback(() => {
    let tries = 5;
    const rest = () => {
      window.clearTimeout(still.current);
      still.current = window.setTimeout(() => {
        if (aim.current !== null && tries-- > 0 && land(aim.current, "instant")) rest();
        else aim.current = null;
      }, 200);
    };
    rest();
  }, [land]);
  const goTo = useCallback((place: number, now = false) => {
    aim.current = place;
    setAt(place);
    // After what changes with it is on the page, such as a slide's editor.
    setWant({ place, now });
  }, []);
  useLayoutEffect(() => {
    // Once each, however often the page is drawn after it.
    if (!want || want === went.current) return;
    if (!places()[want.place]) return;
    went.current = want;
    settle();
    const calm = want.now || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    land(want.place, calm ? "instant" : "smooth");
    // Slides drawn on the way move the place it's going to.
    const page = body.current;
    if (!page) return;
    const seen = new ResizeObserver(() => {
      if (aim.current !== want.place) return seen.disconnect();
      land(want.place, calm ? "instant" : "smooth");
      settle();
    });
    seen.observe(page);
    return () => seen.disconnect();
  }, [want, places, settle, land]);

  useEffect(() => {
    const look = () => {
      if (aim.current !== null) return settle();
      const line = (bar.current?.offsetHeight ?? 0) + (window.innerHeight - (bar.current?.offsetHeight ?? 0)) * 0.4;
      const all = places();
      let here = 0;
      all.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= line) here = i;
      });
      // The last ones may never reach the line.
      const last = all.at(-1);
      if (last && window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && last.getBoundingClientRect().top < window.innerHeight - 40) here = all.length - 1;
      setAt(here);
    };
    // The mouse wheel, a finger or a press takes over at once from a move the keys began.
    const taken = () => (aim.current = null);
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("wheel", taken, { passive: true });
    window.addEventListener("touchmove", taken, { passive: true });
    window.addEventListener("pointerdown", taken, { passive: true, capture: true });
    return () => {
      window.clearTimeout(still.current);
      window.removeEventListener("scroll", look);
      window.removeEventListener("wheel", taken);
      window.removeEventListener("touchmove", taken);
      window.removeEventListener("pointerdown", taken, { capture: true });
    };
  }, [places, settle]);
  /** Another view of the notes: from its start, if the page was scrolled down in the last one. */
  const restart = useCallback(() => {
    const [b, el] = [bar.current, body.current];
    if (b && el && el.getBoundingClientRect().top < b.offsetHeight) goTo(0, true);
    else setAt(0);
  }, [goTo]);
  return { at, goTo, restart, onMove, bar, body };
}

/** Somewhere the arrow keys have work of their own. */
const KEYS_STAY = 'input:not([type="checkbox"]), textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"], [role="toolbar"], [role="listbox"], dialog, details[open] .menu, video, audio, iframe';

function BigArrow({ up, disabled, label, onClick }: { up: boolean; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className="big-arrow" aria-label={label} disabled={disabled} onClick={onClick} data-testid={up ? "notes-previous" : "notes-next"}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={up ? "M5 15.500 12 8.500l7 7" : "M5 8.500l7 7 7-7"} />
      </svg>
    </button>
  );
}

export type NotesViewChoice = { id: string; label: string; /** Something in it needs the teacher. */ warn?: string };

export function NotesView({
  label,
  views,
  view,
  onView,
  places,
  count,
  noun,
  tools,
  under,
  strip,
  children,
  testId,
}: {
  label: string;
  views: NotesViewChoice[];
  view: string;
  onView: (id: string) => void;
  places: Places;
  /** How many slides or pages; 0 for something with none, such as a file. */
  count: number;
  noun: "Slide" | "Page";
  /** Beside the switch. */
  tools?: ReactNode;
  /** A second line in the bar, such as a slide's formatting. */
  under?: ReactNode;
  /** The small pictures. */
  strip?: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  const { at, goTo, onMove, bar, body } = places;
  const side = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(64);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const seen = new ResizeObserver(() => setTall(el.offsetHeight));
    seen.observe(el);
    return () => seen.disconnect();
  }, [bar]);

  const go = useCallback(
    (place: number) => {
      onMove?.();
      goTo(place);
    },
    [goTo, onMove],
  );
  useEffect(() => {
    if (count < 1) return;
    const press = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.target instanceof Element && e.target.closest(KEYS_STAY)) return;
      if (document.querySelector('dialog[open], [role="dialog"]')) return;
      const step = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1, ...(noun === "Slide" && { ArrowDown: 1, ArrowUp: -1 }) }[e.key];
      const to = step ? at + step : e.key === "Home" ? 0 : e.key === "End" ? count - 1 : null;
      // Past the first or the last, the key scrolls the page as it does anywhere.
      if (to === null || to < 0 || to >= count) return;
      e.preventDefault();
      go(to);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [at, count, noun, go]);

  // Another view's small pictures start from the first.
  useEffect(() => {
    if (side.current) side.current.scrollTop = 0;
  }, [view]);
  // The small pictures follow along.
  useEffect(() => {
    const box = side.current;
    const small = box?.querySelectorAll<HTMLElement>("[data-thumb]")[at];
    if (!box || !small) return;
    const [b, s] = [box.getBoundingClientRect(), small.getBoundingClientRect()];
    // The first is always at the very top, never half hidden.
    if (at === 0) box.scrollTop = 0;
    else if (s.top < b.top + 8 || s.bottom > b.bottom - 8) box.scrollTop += s.top - b.top - (b.height - s.height) / 2;
  }, [at, view]);

  return (
    <section aria-label={label} data-testid={testId}>
      <div ref={bar} className="notes-bar" data-testid="notes-bar">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
          <div role="group" aria-label="Show" className="segments max-sm:w-full">
            {views.map((v) => (
              <button key={v.id} type="button" className="segment max-sm:flex-1" aria-pressed={view === v.id} onClick={() => onView(v.id)}>
                {v.label}
                {v.warn && (
                  <span className="notes-warn" title={v.warn}>
                    <span aria-hidden="true">!</span>
                    <span className="sr-only">: {v.warn}</span>
                  </span>
                )}
              </button>
            ))}
          </div>
          {tools}
          {count > 0 && (
            <div className="ml-auto flex items-center gap-3 max-sm:flex-1 max-sm:justify-end">
              {count > 1 && <BigArrow up label={`${noun} before`} disabled={at === 0} onClick={() => go(at - 1)} />}
              <p className="text-center leading-tight">
                <strong className="block text-navy tabular-nums" role="status" data-testid="notes-where">
                  {noun} {Math.min(at, count - 1) + 1} of {count}
                </strong>
                {count > 1 && <span className="text-sm text-slate-600 max-lg:hidden">or arrow keys</span>}
              </p>
              {count > 1 && <BigArrow up={false} label={`Next ${noun.toLowerCase()}`} disabled={at >= count - 1} onClick={() => go(at + 1)} />}
            </div>
          )}
        </div>
        {under}
        <OverPage />
      </div>
      <div className={strip ? "grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[10.5rem_minmax(0,1fr)]" : ""}>
        {strip && (
          <div ref={side} className="notes-strip" style={{ top: tall, height: `calc(100dvh - ${tall}px)` }} data-testid="notes-strip">
            {strip}
          </div>
        )}
        <div ref={body} className="min-w-0 pt-4">
          {children}
        </div>
      </div>
    </section>
  );
}

/** A small picture at the left, which goes to its slide or page. */
export function Thumb({ here, label, caption, onGo, children }: { here: boolean; label: string; caption: ReactNode; onGo: () => void; children: ReactNode }) {
  return (
    <button type="button" className="notes-thumb" data-thumb aria-current={here ? "true" : undefined} aria-label={label} onClick={onGo}>
      <span className="notes-thumb-picture">{children}</span>
      <span className="notes-thumb-words">{caption}</span>
    </button>
  );
}

/** Draws what's inside once it's near the screen, and keeps it: a hundred slides open as fast as ten. */
export function WhenNear({ children, className = "" }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !box.current) return;
    const seen = new IntersectionObserver((all) => all.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "1200px" });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, [near]);
  return (
    <div ref={box} className={className}>
      {near && children}
    </div>
  );
}
