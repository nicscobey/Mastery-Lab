"use client";

import { useInBrowser } from "@/app/ui/local-time";
import { NEEDS_FULL_SCREEN } from "@/lib/practice-page";

// Practice whose teacher requires full screen, on a device that has none (an
// iPhone): said wherever the practice is listed, with no Start that leads
// nowhere (docs/practice-integrity-design.md, rule 8).

/** This practice needs full screen and this device can't do it. */
function useBlocked(required: boolean | undefined) {
  const inBrowser = useInBrowser();
  return Boolean(required) && inBrowser && !document.fullscreenEnabled;
}

/** The Start button or link, unless this device can't do the practice. */
export function StartIfAble({ required, children }: { required: boolean | undefined; children: React.ReactNode }) {
  return useBlocked(required) ? null : children;
}

/** Why there's no Start here. Nothing on a device that can do it. */
export function FullScreenNote({ required, className = "" }: { required: boolean | undefined; className?: string }) {
  if (!useBlocked(required)) return null;
  return (
    <p className={`text-sm text-slate-700 ${className}`} data-testid="needs-full-screen">
      {NEEDS_FULL_SCREEN}
    </p>
  );
}
