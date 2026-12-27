"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ResultList } from "@/app/ui/review-classes";
import { syncObjectivesToClasses, type ClassResult } from "@/lib/assignment-actions";
import type { SyncOption } from "@/lib/objective-sync";

// After the review's objectives change: offer the change to its classes
// (docs/review-classes-design.md §3, decision 5). Additions start ticked,
// removals unticked; locked classes are shown disabled with the reason.

export function ObjectiveSyncPrompt({
  reviewId,
  additions,
  removals,
  titleFor,
  onClose,
}: {
  reviewId: string;
  additions: SyncOption[];
  removals: SyncOption[];
  titleFor: (id: string) => string;
  onClose: () => void;
}) {
  const key = (kind: "add" | "remove", o: SyncOption) => `${kind}:${o.assignmentId}`;
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set([...additions.filter((o) => o.checked).map((o) => key("add", o)), ...removals.filter((o) => o.checked).map((o) => key("remove", o))]),
  );
  const [results, setResults] = useState<ClassResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (k: string, on: boolean) =>
    setChecked((s) => {
      const next = new Set(s);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });

  function apply() {
    const byClass = new Map<string, { assignmentId: string; add: string[]; remove: string[] }>();
    const entry = (id: string) => byClass.get(id) ?? byClass.set(id, { assignmentId: id, add: [], remove: [] }).get(id)!;
    for (const o of additions) if (!o.locked && checked.has(key("add", o))) entry(o.assignmentId).add.push(...o.objectiveIds);
    for (const o of removals) if (!o.locked && checked.has(key("remove", o))) entry(o.assignmentId).remove.push(...o.objectiveIds);
    const changes = [...byClass.values()];
    if (changes.length === 0) return onClose();
    setError(null);
    startTransition(async () => {
      const r = await syncObjectivesToClasses(reviewId, changes);
      if ("error" in r) setError(r.error);
      else setResults(r.results);
    });
  }

  const group = (kind: "add" | "remove", options: SyncOption[]) => {
    if (options.length === 0) return null;
    const ids = [...new Set(options.flatMap((o) => o.objectiveIds))];
    const names = ids.map(titleFor).join(", ");
    return (
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-900">
          {kind === "add" ? `Add ${names} to these periods too?` : `Remove ${names} from these periods too?`}
        </legend>
        {kind === "remove" && (
          <p className="text-sm text-slate-500">Nothing is removed unless you tick a period.</p>
        )}
        <ul className="space-y-1.5">
          {options.map((o) => {
            const k = key(kind, o);
            return (
              <li key={k}>
                <label className={`flex items-start gap-2 text-sm ${o.locked ? "text-slate-400" : "text-slate-800"}`}>
                  <input
                    type="checkbox"
                    disabled={o.locked !== null || pending || results !== null}
                    checked={!o.locked && checked.has(k)}
                    onChange={(e) => toggle(k, e.target.checked)}
                    className="mt-0.5 accent-brand-600"
                  />
                  <span>
                    <span className="font-medium">{o.label}</span>
                    {o.mode === "graded" && <span> (graded)</span>}
                    {(o.locked ?? o.note) && (
                      <span className={`block ${o.locked ? "text-slate-500" : "text-slate-600"}`}>{o.locked ?? o.note}</span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
    );
  };

  return (
    <div className="space-y-4 rounded-lg border border-brand-200 bg-brand-50 p-4" data-testid="objective-sync">
      <p className="text-sm text-slate-700">
        Saved for the practice. Each period keeps its own skills until you change them there or here.
      </p>
      {group("add", additions)}
      {group("remove", removals)}
      {results && <ResultList results={results} />}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {!results && (
          <button type="button" onClick={apply} disabled={pending} aria-busy={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : "Apply to ticked periods"}
          </button>
        )}
        <button type="button" onClick={onClose} disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {results ? "Done" : "Not now"}
        </button>
      </div>
    </div>
  );
}
