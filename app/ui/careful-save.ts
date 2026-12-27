"use client";

import { useCallback, useEffect, useRef } from "react";
import { askConfirm } from "@/app/ui/confirm";
import type { SaveResult } from "@/app/ui/save-status";
import { saveCarefully, type CarefulKind } from "@/lib/careful-save-actions";
import type { Rubric } from "@/lib/rubric";
import { textMark } from "@/lib/text-mark";

const KEPT_OUT = "This was changed in another window. Copy what you need from here, then reload the page to see the newer version.";

/** The first few and the last few: the ones that can have arrived when a connection drops and comes back. */
const keepSome = <T,>(sent: T[]): T[] => {
  const different = sent.filter((v, i) => i === 0 || textMark(v) !== textMark(sent[i - 1]));
  return different.length > 8 ? [...different.slice(0, 4), ...different.slice(-4)] : different;
};

/**
 * A save for useAutosave that won't quietly save over a newer version from
 * another window or teacher: it asks. `start`: the text as the page got
 * it. `open`: false while its editor is closed, which then opens with `start`.
 */
export function useCarefulSave<T extends string | Rubric>(kind: CarefulKind, courseId: string, id: string, start: T, open = true) {
  const mark = useRef<string | null>(null);
  const keptOut = useRef(false);
  const first = useRef(start);
  // Sent, with no answer yet: any of these may be what's saved now.
  const unanswered = useRef<T[]>([]);
  useEffect(() => {
    if (open) return;
    first.current = start;
    mark.current = null;
    unanswered.current = [];
    keptOut.current = false;
  }, [open, start]);
  return useCallback(
    async (value: T): Promise<SaveResult> => {
      if (keptOut.current) return { error: KEPT_OUT, retry: false };
      const before = unanswered.current;
      unanswered.current = keepSome([...before, value]);
      let r = await saveCarefully(kind, courseId, id, value, (mark.current ??= textMark(first.current)), before);
      if (r.newer) {
        const mine = await askConfirm({
          message: "Save over the newer version? This was changed in another window, or by another teacher, after you opened it here.",
          action: "Save mine over it",
          stay: "Don’t save mine",
          danger: true,
        });
        if (!mine) {
          keptOut.current = true;
          return { error: KEPT_OUT, retry: false };
        }
        r = await saveCarefully(kind, courseId, id, value, null);
      }
      if (r.mark) {
        mark.current = r.mark;
        unanswered.current = [];
      }
      return r.error ? { error: r.error, retry: r.retry } : undefined;
    },
    [kind, courseId, id],
  );
}
