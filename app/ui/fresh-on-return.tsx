"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** This document's own Back is looked at once: later visits within the app fetch the page anyway. */
let looked = false;

/** Opened by Back, from the copy the browser had kept (nothing came over the network). */
function openedFromCopy() {
  if (looked) return false;
  looked = true;
  const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return nav?.type === "back_forward" && !nav.transferSize;
}

/**
 * A page whose work opens at its own address (a lab, a lesson): coming Back
 * to it, the browser may show the copy it kept from before the work was
 * started. This asks for the page as it is now.
 */
export function FreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    if (openedFromCopy()) router.refresh();
    // The other way a browser keeps a page: whole, as it was left.
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) router.refresh();
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, [router]);
  return null;
}

/** The page the browser's Back or Forward last went to, until it's been read again. */
let wentBackTo: string | null = null;
/** Pages on the screen that want to hear of it: Next.js can show the page before the browser says it went back. */
const onScreen = new Set<() => void>();
if (typeof window !== "undefined")
  window.addEventListener("popstate", () => {
    wentBackTo = window.location.pathname;
    onScreen.forEach((look) => look());
  });

/**
 * For a page that others change too: within the app, Back and Forward show it
 * as it was left, without asking the server (a link there does ask). This
 * reads it again.
 */
export function useFreshOnBack() {
  const router = useRouter();
  // Next.js runs this again each time a page it kept is shown.
  useEffect(() => {
    const here = window.location.pathname;
    const look = () => {
      if (wentBackTo !== here) return;
      wentBackTo = null;
      router.refresh();
    };
    look();
    onScreen.add(look);
    return () => void onScreen.delete(look);
  }, [router]);
}
