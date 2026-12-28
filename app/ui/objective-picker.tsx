"use client";

import Link from "next/link";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { ObjectiveSyncPrompt } from "@/app/ui/objective-sync-prompt";
import { additionOptions, removalOptions, type SyncClass, type SyncOption } from "@/lib/objective-sync";
import { MIN_ACTIVE_QUESTIONS } from "@/lib/pool-rules";
import { addableObjectives, mergeObjectives, type PickerObjective } from "@/lib/review-objective-choices";
import { classMaterialsPath } from "@/lib/paths";
import { setReviewObjectives } from "@/lib/review-actions";

type Objective = PickerObjective;

const label = (o: Objective) => (o.code ? `${o.code} · ${o.title}` : o.title);

function Readiness({ o }: { o: Objective }) {
  return o.ready ? (
    <span className="shrink-0 text-xs font-medium text-accent-700">{o.activeQuestions} active</span>
  ) : (
    <span className="shrink-0 text-xs font-medium text-amber-700">
      {o.activeQuestions} of {MIN_ACTIVE_QUESTIONS} active
    </span>
  );
}

/**
 * Choose and order a practice's skills (the class's own and shared ones).
 * Saved explicitly; afterwards the change is offered to the periods that have
 * it (docs/review-classes-design.md §3).
 */
export function ObjectivePicker({
  courseId,
  reviewId,
  selected,
  available,
  editable,
  classes = [],
}: {
  courseId: string;
  reviewId: string;
  selected: Objective[];
  available: Objective[];
  editable: boolean;
  classes?: SyncClass[];
}) {
  // What the page knew when it loaded, then the latest props: an objective
  // removed in this session (or saved out of the review) stays addable.
  const [sessionStart] = useState(() => [...selected, ...available]);
  const all = mergeObjectives(sessionStart, selected, available);
  const [ids, setIds] = useState(selected.map((o) => o.id));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const [offer, setOffer] = useState<{ additions: SyncOption[]; removals: SyncOption[] } | null>(null);
  const dirty = ids.join() !== selected.map((o) => o.id).join();
  const chosen = ids.map((id) => all.get(id)).filter((o) => o !== undefined);
  const remaining = addableObjectives(all, ids);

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
    const before = selected.map((o) => o.id);
    const added = ids.filter((id) => !before.includes(id));
    const removed = before.filter((id) => !ids.includes(id));
    setOffer(null);
    startTransition(async () => {
      const result = await setReviewObjectives(reviewId, ids);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setSaved(true);
      const additions = additionOptions(classes, added, (id) => all.get(id)?.ready ?? false);
      const removals = removalOptions(classes, removed);
      if (additions.length > 0 || removals.length > 0) setOffer({ additions, removals });
    });
  }

  return (
    <div className="space-y-4">
      {chosen.length === 0 ? (
        <p className="text-sm text-slate-500">No skills yet. Add at least one below.</p>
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
              <p className="text-sm font-medium text-slate-700">Add a skill</p>
              <ul className="mt-2 space-y-1">
                {remaining.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-md px-3 py-1.5 hover:bg-slate-50">
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{label(o)}</span>
                    <Readiness o={o} />
                    <button
                      type="button"
                      onClick={() => change([...ids, o.id])}
                      aria-label={`Add ${o.title}`}
                      className="shrink-0 rounded px-2 py-0.5 text-sm font-medium text-brand-700 hover:bg-brand-50"
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              {all.size === 0 ? "This class has no skills yet. " : "Every skill in this class is in this practice. "}
              <Link href={classMaterialsPath(courseId, { kind: "skills" })} className="font-medium text-brand-700 hover:text-brand-800">
                See this class&rsquo;s skills
              </Link>
              . To use a skill from another class, share it with this class from its skill page.
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={!dirty || pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save skills"}
            </button>
            {saved && !dirty && (
              <span role="status" className="text-sm text-accent-700">
                Saved
              </span>
            )}
            {dirty && <span className="text-sm text-amber-700">Unsaved changes</span>}
          </div>
          {offer && (
            <ObjectiveSyncPrompt
              reviewId={reviewId}
              additions={offer.additions}
              removals={offer.removals}
              titleFor={(id) => {
                const o = all.get(id);
                return o ? label(o) : "a skill";
              }}
              onClose={() => setOffer(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
