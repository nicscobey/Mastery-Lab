"use client";

import { Message } from "@/app/ui/message";
import { useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import { applyDrops, saveDrops, undoDrops } from "@/lib/drop-actions";
import { parseDrops } from "@/lib/drop-lowest";
import type { GradebookCategory } from "@/lib/gradebook";
import { applyLabel } from "@/lib/late-policy";

// Class settings › Gradebook categories › Drop the lowest
// (docs/letter-grades-semesters-design.md). It saves as it's typed, and no
// grade changes until it's applied, like the late policy.

/** `kept`: the categories still on the page; a removed one takes its number with it. */
export function useDrops(courseId: string, categories: GradebookCategory[], startChanges: number, kept: string[]) {
  const toast = useToast();
  const [applied, setApplied] = useState<Record<string, number>>(() => Object.fromEntries(categories.map((c) => [c.id, c.drop])));
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(categories.map((c) => [c.id, String(c.dropDraft ?? c.drop)])));
  const [changes, setChanges] = useState(startChanges);
  const [busy, setBusy] = useState<"apply" | "undo" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useAutosave(async (drops: Record<string, number>) => {
    const r = await saveDrops(courseId, drops);
    if (r.changes !== undefined) setChanges(r.changes);
    return r;
  });
  const numbers = (from: Record<string, string>) =>
    Object.fromEntries(kept.flatMap((id) => (from[id] !== undefined && parseDrops(from[id]) !== null ? [[id, parseDrops(from[id])!]] : [])));
  const now = numbers(texts);
  const problem = kept.some((id) => texts[id] !== undefined && parseDrops(texts[id]) === null);
  const run = async (which: "apply" | "undo") => {
    setBusy(which);
    const r = await (which === "apply" ? applyDrops(courseId) : undoDrops(courseId));
    setBusy(null);
    setError(r.error ?? null);
    if (r.error) return;
    if (which === "apply") {
      setApplied(now);
      toast({ message: changes ? `Applied. ${changes} ${changes === 1 ? "grade" : "grades"} changed.` : "Applied." });
    } else {
      setTexts(Object.fromEntries(kept.map((id) => [id, String(applied[id] ?? 0)])));
    }
  };
  return {
    text: (id: string | null) => (id ? (texts[id] ?? "0") : "0"),
    bad: (id: string | null) => id !== null && texts[id] !== undefined && parseDrops(texts[id]) === null,
    type: (id: string, text: string) => {
      const next = { ...texts, [id]: text };
      setTexts(next);
      if (parseDrops(text) !== null) save.schedule(numbers(next));
    },
    waiting: Object.entries(now).some(([id, n]) => n !== (applied[id] ?? 0)),
    used: Object.values(now).some((n) => n > 0),
    problem,
    changes,
    busy,
    error,
    save,
    run,
  };
}
export type Drops = ReturnType<typeof useDrops>;

export function DropInput({ drops, id, name }: { drops: Drops; id: string | null; name: string }) {
  return (
    <input
      aria-label={`${name}: scores to drop`}
      inputMode="numeric"
      maxLength={2}
      className={`${inputClass} mt-0 w-16 text-right`}
      value={drops.text(id)}
      // A new category gets its number once it's saved.
      disabled={id === null || drops.busy !== null}
      aria-invalid={drops.bad(id) || undefined}
      onChange={(e) => id && drops.type(id, e.target.value)}
    />
  );
}

/** Under the categories: what dropping does, and a change that waits. */
export function DropsWaiting({ drops }: { drops: Drops }) {
  const { waiting, problem, busy, save, changes, error } = drops;
  if (!waiting && !drops.used && !problem) return null;
  return (
    <div className="space-y-3 border-t border-slate-200 pt-4 text-sm" data-testid="drop-lowest">
      <p className="text-slate-600">
        STEMwise drops the scores that hurt a category most, Missing work included. At least one score always stays, and excused work never uses one up.
      </p>
      {problem && (
        <p role="alert" className="font-medium text-red-700">
          Not saved: drop a whole number of scores, from 0 to 20.
        </p>
      )}
      {(waiting || save.state === "error") && !problem && (
        <Message kind="warn" testId="drops-waiting">
          <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-60 text-slate-900" role="status">
            <span className="font-semibold">Not applied yet:</span>{" "}
            {save.state === "saving" ? "checking grades…" : changes === 0 ? "no grade changes." : `changes ${changes} ${changes === 1 ? "student’s grade" : "students’ grades"}.`}
          </p>
          <SavedCheck state={save.state} error={save.error} />
          <button type="button" className={secondaryButtonClass} disabled={busy !== null || save.state === "saving"} onClick={() => drops.run("undo")}>
            {busy === "undo" ? "Undoing…" : "Undo changes"}
          </button>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy !== null || save.state === "saving" || save.state === "error"}
            onClick={() => drops.run("apply")}
          >
            {busy === "apply" ? "Applying…" : applyLabel(changes)}
          </button>
          </div>
        </Message>
      )}
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
