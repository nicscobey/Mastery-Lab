"use client";

import { useEffect, useRef, type RefObject } from "react";

// A bar that stays put while the page scrolls under it: once something is
// under it, it gets `data-over-page`, and app/look.css gives it a soft shadow
// ("Bars that stay put"). At the top of the page it looks as it always did.
// CSS can't ask this in every browser yet.

/** What comes right after the bar on the page. */
function after(bar: Element): Element | null {
  for (let at: Element | null = bar; at && at !== document.body; at = at.parentElement)
    for (let next = at.nextElementSibling; next; next = next.nextElementSibling)
      if (next.getClientRects().length > 0 && !["absolute", "fixed"].includes(getComputedStyle(next).position)) return next;
  return null;
}

/** Looks now, and again whenever the page, a panel or a table scrolls (those two don't reach the window by themselves). */
export function whenItScrolls(look: () => void) {
  look();
  window.addEventListener("scroll", look, { passive: true, capture: true });
  window.addEventListener("resize", look);
  return () => {
    window.removeEventListener("scroll", look, { capture: true });
    window.removeEventListener("resize", look);
  };
}

/** `under`: what goes under it, if that isn't what comes next. `mark`: what gets the shadow, if not the bar. */
export function useOverPage(bar: RefObject<Element | null>, { under, mark }: { under?: RefObject<Element | null>; mark?: RefObject<Element | null> } = {}) {
  useEffect(() => {
    const look = () => {
      const b = bar.current;
      if (!b) return;
      const next = under ? under.current : after(b);
      const over = next !== null && b.getClientRects().length > 0 && b.getBoundingClientRect().bottom - next.getBoundingClientRect().top > 1;
      (mark?.current ?? b).toggleAttribute("data-over-page", over);
    };
    return whenItScrolls(look);
  }, [bar, under, mark]);
}

/** The last thing inside a bar that stays put. `within`: the bar is the first line of what stays, with notices under it. */
export function OverPage({ within = false }: { within?: boolean }) {
  const here = useRef<HTMLSpanElement>(null);
  const bar = useRef<Element | null>(null);
  const mark = useRef<Element | null>(null);
  useEffect(() => {
    mark.current = here.current?.parentElement ?? null;
    bar.current = within ? (mark.current?.parentElement ?? null) : mark.current;
  }, [within]);
  useOverPage(bar, { mark });
  return <span ref={here} hidden />;
}
