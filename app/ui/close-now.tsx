"use client";

import { useState } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { closeTestPeriodNow } from "@/lib/test-actions";
import { ownLaterDates } from "@/lib/test-live-actions";
import { closeNowAsk } from "@/lib/test-rules";

const when = (iso: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Asks before "Close now", naming who can still take it: students keep a later date of their own. */
export async function askCloseNow(assignmentId: string, label: string, kindWord: string, inProgress: number): Promise<boolean> {
  const own = await ownLaterDates(assignmentId).catch(() => null);
  return askConfirm({ ...closeNowAsk(label, kindWord, inProgress, own, when), action: "Close now" });
}

/** "Close now" on a period's row. */
export function CloseNowButton({ courseId, assignmentId, label, inProgress }: { courseId: string; assignmentId: string; label: string; inProgress: number }) {
  const [busy, setBusy] = useState<"asking" | "closing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function close() {
    setError(null);
    setBusy("asking");
    try {
      if (!(await askCloseNow(assignmentId, label, "assessment", inProgress))) return;
      setBusy("closing");
      const r = await closeTestPeriodNow(courseId, assignmentId);
      if (r?.error) setError(r.error);
    } catch {
      setError("Couldn't reach STEMwise. Check your connection, then try again.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <button type="button" className="btn btn-small btn-plain" disabled={busy !== null} aria-busy={busy !== null} onClick={() => void close()}>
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
