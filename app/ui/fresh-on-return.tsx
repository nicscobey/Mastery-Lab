"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * A page whose work opens at its own address (a lab, a lesson): coming Back
 * to it, the browser may show it as it was before the work was started. It
 * asks for the page as it is now.
 */
export function FreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) router.refresh();
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, [router]);
  return null;
}
