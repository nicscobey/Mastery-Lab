"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { useInBrowser } from "@/app/ui/local-time";

/**
 * The search box and one filter over a list in Admin. What's looked for is in
 * the address, so Back from a page it links to comes back to the same list.
 */
export function useListSearch<F extends string | null>({ search, filter: shownFilter, page, addressOf }: {
  search: string;
  filter: F;
  /** How many rows a new search starts with. */
  page: number;
  addressOf: (q: string, filter: F, show: number) => string;
}) {
  const router = useRouter();
  const ready = useInBrowser();
  const [typed, setTyped] = useState(search);
  // Kept here, so typing right after choosing one doesn't go back to the one before.
  const [filter, setFilter] = useState(shownFilter);
  const [pending, start] = useTransition();
  // Typed, and not looked for yet.
  const [waiting, setWaiting] = useState(false);
  // The address changed some other way (Back, or "← People"): show what it says.
  const [seen, setSeen] = useState({ search, shownFilter });
  if (!pending && (seen.search !== search || seen.shownFilter !== shownFilter)) {
    setSeen({ search, shownFilter });
    if (typed.trim() !== search && !waiting) setTyped(search);
    if (!waiting) setFilter(shownFilter);
  }
  const go = (q: string, f: F, show = page) => {
    setWaiting(false);
    setTyped(q);
    setFilter(f);
    start(() => router.replace(addressOf(q.trim(), f, show), { scroll: false }));
  };
  // A moment after the last key. Leaving the page before that and coming back looks it up then.
  const lookUp = useEffectEvent(() => go(typed, filter));
  useEffect(() => {
    if (!waiting) return;
    const wait = setTimeout(lookUp, 250);
    // Someone who opens a link before that is leaving: changing the address now
    // would stop the page they chose from opening.
    const leaving = (e: MouseEvent) => {
      const newTab = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
      if (!newTab && e.target instanceof Element && e.target.closest("a[href]")) clearTimeout(wait);
    };
    document.addEventListener("click", leaving, true);
    return () => {
      clearTimeout(wait);
      document.removeEventListener("click", leaving, true);
    };
  }, [waiting, typed]);
  const type = (q: string) => {
    setTyped(q);
    setWaiting(true);
  };
  // Not while the list is about to change. What a row opens would go with the row,
  // and in Safari a click that's under way as the page gets shorter is lost.
  const settled = ready && !waiting && !pending;
  return { typed, type, filter, go, pending, ready, settled };
}
