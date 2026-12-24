"use client";

import { useEffect, useState } from "react";
import { sayGrading } from "@/lib/grading-together-actions";

const EVERY = 30_000;

/**
 * Who else in the class has which student's work open, by student id. Says
 * which one this page has open too (null: only looking). `on`: more than one
 * person teaches the class; without that it asks nothing.
 */
export function useGradingNow(activityId: string, studentId: string | null, on: boolean): Record<string, string> {
  const [others, setOthers] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!on) return;
    let live = true;
    const say = () => {
      // Not while the page is in the background: they aren't grading then.
      if (document.visibilityState !== "visible") return;
      sayGrading(activityId, studentId).then(
        (r) => live && setOthers(r),
        () => {},
      );
    };
    say();
    const timer = setInterval(say, EVERY);
    document.addEventListener("visibilitychange", say);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", say);
    };
  }, [activityId, studentId, on]);
  // Leaving the page lets go of the student at once, not 90 seconds later.
  useEffect(() => {
    if (!on) return;
    // Closing the tab or loading another page doesn't wait for an action, so that one goes on its own.
    const gone = () => void fetch("/api/grading-now", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ activityId }), keepalive: true }).catch(() => {});
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("pagehide", gone);
      sayGrading(activityId, null).catch(() => {});
    };
  }, [activityId, on]);
  return others;
}
