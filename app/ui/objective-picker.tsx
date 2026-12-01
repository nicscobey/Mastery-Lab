"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { MIN_ACTIVE_QUESTIONS } from "@/lib/pool-rules";
import { setReviewObjectives } from "@/lib/review-actions";

type Objective = {
  id: string;
  code: string | null;
  title: string;
  activeQuestions: number;
  ready: boolean;
};

const label = (o: Objective) => (o.code ? `${o.code} · ${o.title}` : o.title);

function Readiness({ o }: { o: Objective }) {
  return o.ready ? (
    <span className="shrink-0 text-xs font-medium text-emerald-700">{o.activeQuestions} active</span>
  ) : (
    <span className="shrink-0 text-xs font-medium text-amber-700">
      {o.activeQuestions} of {MIN_ACTIVE_QUESTIONS} active
    </span>
  );
}

/** Choose and order a review's objectives. Saved explicitly. */
export function ObjectivePicker({
  reviewId,
  selected,
  available,
  editable,
}: {
  reviewId: string;
  selected: Objective[];
  available: Objective[];
  editable: boolean;
}) {
  const all = new Map([...selected, ...available].map((o) => [o.id, o]));
  const [ids, setIds] = useState(selected.map((o) => o.id));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = ids.join() !== selected.map((o) => o.id).join();
  const chosen = ids.map((id) => all.get(id)).filter((o) => o !== undefined);
  const remaining = [...all.values()].filter((o) => !ids.includes(o.id) && available.some((a) => a.id === o.id));

  const change = (next: string[]) => {
    setIds(next);
    setSaved(false);
    setError(null);
  };
  const move = (index: number, by: number) => {
    const next = [...ids];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    change(next);
  };

  function save() {
    startTransition(async () => {
      const result = await setReviewObjectives(reviewId, ids);
      if (result?.error) setError(result.error);
      else setSaved(true);
    });
  }

  return (
    <div className="space-y-4">
      {chosen.length === 0 ? (
        <p className="text-sm text-slate-500">No objectives yet. Add at least one below.</p>
      ) : (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {chosen.map((o, index) => (
            <li key={o.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-5 shrink-0 text-sm text-slate-400">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{label(o)}</span>
              <Readiness o={o} />
              {editable && (
                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move ${o.title} up`}
                    className="rounded px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === chosen.length - 1}
                    aria-label={`Move ${o.title} down`}
                    className="rounded px-1.5 py-0.5 text-sm text-slate-500 hover:bg-slate-100 disabled:invisible"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => change(ids.filter((x) => x !== o.id))}
                    aria-label={`Remove ${o.title}`}
                    className="rounded px-2 py-0.5 text-sm text-slate-500 hover:bg-slate-100"
                  >
                    Remove
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      {editable && (
        <>
          {remaining.length > 0 ? (
            <div>
              <p className="text-sm font-medium text-slate-700">Add an objective</p>
              <ul className="mt-2 space-y-1">
                {remaining.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-md px-3 py-1.5 hover:bg-slate-50">
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{label(o)}</span>
                    <Readiness o={o} />
                    <button
                      type="button"
                      onClick={() => change([...ids, o.id])}
                      aria-label={`Add ${o.title}`}
                      className="shrink-0 rounded px-2 py-0.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              {all.size === 0 ? "You don't have any objectives yet. " : "All your objectives are in this review. "}
              <Link href="/question-bank" className="font-medium text-indigo-700 hover:text-indigo-800">
                Go to the Question Bank
              </Link>
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={!dirty || pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save objectives"}
            </button>
            {saved && !dirty && (
              <span role="status" className="text-sm text-emerald-700">
                Saved
              </span>
            )}
            {dirty && <span className="text-sm text-amber-700">Unsaved changes</span>}
          </div>
        </>
      )}
    </div>
  );
}
