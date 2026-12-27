"use client";

import { useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { useReportSaving, type SaveResult, type SaveState } from "@/app/ui/save-status";
import { changedDates, confirmWords, type WorkDates } from "@/lib/confirm-dates";
import { DATES_CHANGED } from "@/lib/keep-newer";

// Dates on assigned work (docs/ux-principles.md §5): changing one doesn't
// save it. The period keeps its dates until the teacher clicks a button that
// says what will happen ("Move Period 2 to Mon, Jan 11"), or Cancel.

/** `fromServer`: the dates as saved. `save` sends the new ones, and the ones the change was made on. */
export function useWorkDates<T extends WorkDates>(fromServer: T, save: (dates: T, was: T) => Promise<SaveResult>) {
  const [saved, setSaved] = useState(fromServer);
  const [draft, setDraft] = useState<{ dates: T; at: number } | null>(null);
  const [saving, setSaving] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  // Sent without an answer: any of these may be the dates now.
  const unanswered = useRef<T[]>([]);
  // Changed somewhere else (Shift all dates, Close now): those are the dates
  // now, and a change typed over the old ones is let go.
  const key = JSON.stringify(fromServer);
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    if (changedDates(saved, fromServer).length > 0) setDraft(null);
    setSaved(fromServer);
  }
  const dates = draft?.dates ?? saved;
  const waiting = draft !== null && changedDates(saved, draft.dates).length > 0;
  const state: SaveState = saving === "saving" ? "saving" : waiting ? (error ? "failed" : "waiting") : saving;
  useReportSaving(state);
  return {
    /** As typed, for the fields. */
    dates,
    /** What students have. */
    saved,
    waiting,
    busy: saving === "saving",
    state,
    error,
    at: draft?.at ?? 0,
    change: (next: T) => {
      setError(null);
      setDraft({ dates: next, at: Date.now() });
    },
    cancel: () => {
      setError(null);
      setDraft(null);
    },
    confirm: async () => {
      if (!draft) return;
      setSaving("saving");
      setError(null);
      let problem: string | null = null;
      try {
        problem = (await save(draft.dates, saved))?.error ?? null;
        // Changed "somewhere else" by this page's own last try, whose answer got lost.
        while (problem === DATES_CHANGED && unanswered.current.length) problem = (await save(draft.dates, unanswered.current.pop()!))?.error ?? null;
        unanswered.current = [];
      } catch {
        unanswered.current = [...unanswered.current.slice(-4), draft.dates];
        problem = "Couldn't reach STEMwise. Check your connection, then try again.";
      }
      if (problem) {
        setSaving("idle");
        setError(problem);
        return;
      }
      // Unless the page has newer ones already: a change made elsewhere came back with the save.
      setSaved((cur) => (cur === saved ? draft.dates : cur));
      // Typed again while it saved: that change waits for its own click.
      setDraft((cur) => (cur === draft ? null : cur));
      setSaving("saved");
    },
  };
}

/** The yellow box under a period's dates while a change waits. `problem`: why these dates can't be used. */
export function ConfirmDates<T extends WorkDates>({
  label,
  work,
  problem = null,
  oneWay = false,
  disabled = false,
  onCancel,
}: {
  label: string;
  work: ReturnType<typeof useWorkDates<T>>;
  problem?: string | null;
  /** Once it opens, its dates can only move later. */
  oneWay?: boolean;
  disabled?: boolean;
  onCancel?: () => void;
}) {
  // Changed somewhere else first: the new dates are here, and this says so.
  if (!work.waiting) return work.error ? <Message kind="warn" testId="dates-changed">{work.error}</Message> : null;
  const words = confirmWords(label, work.saved, work.dates, { now: work.at, oneWay });
  return (
    <Message kind="warn" testId="dates-waiting" className="text-left text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-60 text-slate-900" role="status">
          <p>
            <span className="font-semibold">Not changed yet:</span> {words.still}
          </p>
          {problem ? <p className="font-medium text-red-700">{problem}</p> : words.warning && <p>{words.warning}</p>}
          {work.error && <p className="font-medium text-red-700">Not saved: {work.error}</p>}
        </div>
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={work.busy}
          onClick={() => {
            work.cancel();
            onCancel?.();
          }}
        >
          Cancel
        </button>
        <button type="button" className={`${primaryButtonClass} max-w-full whitespace-normal`} disabled={work.busy || disabled || problem !== null} aria-busy={work.busy} onClick={() => void work.confirm()} data-testid="confirm-dates">
          {work.busy ? "Saving…" : words.button}
        </button>
      </div>
    </Message>
  );
}

/** The same box as a table row of its own, under the period's. It stays in view when a phone scrolls the table sideways. */
export function ConfirmDatesRow<T extends WorkDates>({ columns, ...props }: { columns: number } & Parameters<typeof ConfirmDates<T>>[0]) {
  if (!props.work.waiting && !props.work.error) return null;
  return (
    <tr className="row-more">
      <td colSpan={columns} className="px-3 py-2">
        <div className="sticky left-3 max-w-[min(100%,calc(100vw-4.5rem))]">
          <ConfirmDates {...props} />
        </div>
      </td>
    </tr>
  );
}
