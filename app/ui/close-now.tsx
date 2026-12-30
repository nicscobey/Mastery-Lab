"use client";

import { useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { closeTestPeriodNow } from "@/lib/test-actions";
import { whoCloseNowEnds } from "@/lib/test-live-actions";
import { closeNowAsk } from "@/lib/test-rules";

const when = (iso: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export const COULDNT_ASK = "Couldn't check who's taking it, so it's still open. Check your connection, then try again.";

/**
 * Asks before "Close now", naming who can still take it: students keep a later
 * date of their own. Who is taking it is read when it's pressed, and again
 * after the answer: someone may have begun meanwhile. Throws when it can't be read.
 */
export async function askCloseNow(assignmentId: string, label: string, kindWord: string, title?: string): Promise<boolean> {
  let facts = await whoCloseNowEnds(assignmentId);
  for (;;) {
    if (!facts) throw new Error("Could not read who is taking it.");
    if (!(await askConfirm({ ...closeNowAsk(label, kindWord, facts.taking.length, facts.own, when, title), action: "Close now" }))) return false;
    const told = facts.taking;
    facts = await whoCloseNowEnds(assignmentId);
    if (facts?.taking.every((id) => told.includes(id))) return true;
  }
}

/** "Close now" on a period's row. */
export function CloseNowButton({ courseId, assignmentId, label, title, className = "btn-small", onClosed }: { courseId: string; assignmentId: string; label: string; /** Where several assessments are listed. */ title?: string; className?: string; onClosed?: () => void }) {
  const [busy, setBusy] = useState<"asking" | "closing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function close() {
    setError(null);
    setBusy("asking");
    try {
      const yes = await askCloseNow(assignmentId, label, "assessment", title).catch(() => null);
      if (yes === null) setError(COULDNT_ASK);
      if (!yes) return;
      setBusy("closing");
      const r = await closeTestPeriodNow(courseId, assignmentId);
      if (r?.error) setError(r.error);
      else onClosed?.();
    } catch {
      setError("Couldn't reach STEMwise. Check your connection, then try again.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <button type="button" className={`btn btn-plain ${className}`} aria-label={title && `Close now: ${title}, ${label}`} disabled={busy !== null} aria-busy={busy !== null} onClick={() => void close()}>
        {busy === "closing" ? "Closing…" : "Close now"}
      </button>
      {error && (
        <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </>
  );
}
