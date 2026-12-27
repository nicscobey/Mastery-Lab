"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { ActionButton } from "@/app/ui/action-button";
import {
  AssignmentSettingsForm,
  ExtendDeadlineForm,
  PracticeDueForm,
  ReferenceSheetsForm,
} from "@/app/ui/assignment-forms";
import { AssignmentObjectivesEditor } from "@/app/ui/assignment-objectives-editor";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { localInputToIso, LocalTime, useInBrowser } from "@/app/ui/local-time";
import { ModeBadge } from "@/app/ui/review-status";
import { StatusBadge } from "@/app/ui/student-class-list";
import { changeFromForm, planChange, type FormKind, type PlanClass } from "@/lib/apply-to-classes";
import { applyToClasses, assignmentAction, type ClassResult } from "@/lib/assignment-actions";
import { practicePath, practicePeriodPath } from "@/lib/paths";
import { SHEETS, type SheetId } from "@/lib/reference-sheets/registry";
import type { ClassRow } from "@/lib/review-classes";

// The practice page's Periods section (docs/review-classes-design.md §1–2):
// one row per period, settings inline for one period at a time, and "Apply to
// all periods" with a preview first and a result per period.

const sheetTitles = (ids: SheetId[]) =>
  ids.length ? SHEETS.filter((s) => ids.includes(s.id)).map((s) => s.title).join(", ") : "No reference sheets";

export function ReviewClasses({
  courseId,
  reviewId,
  rows,
  plan,
}: {
  courseId: string;
  reviewId: string;
  rows: ClassRow[];
  /** The same classes, as the Apply to all planner sees them. */
  plan: PlanClass[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const open = rows.filter((r) => r.live);
  const closed = rows.filter((r) => !r.live);

  if (rows.length === 0) {
    return <p className="px-5 py-5 text-sm text-slate-500">Not assigned to any period yet.</p>;
  }
  const list = (items: ClassRow[]) => (
    <ul className="divide-y divide-slate-100">
      {items.map((r) => (
        <ClassRowItem
          key={r.id}
          href={practicePeriodPath(courseId, reviewId, r.classId)}
          practiceHref={practicePath(courseId, reviewId)}
          reviewId={reviewId}
          row={r}
          editing={editing === r.id}
          onEdit={() => setEditing(editing === r.id ? null : r.id)}
        />
      ))}
    </ul>
  );

  return (
    <div data-testid="review-classes">
      {list(open)}
      {closed.length > 0 && (
        <div className="border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowClosed((s) => !s)}
            className="w-full px-5 py-3 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            aria-expanded={showClosed}
          >
            {showClosed ? "Hide closed periods" : `Show ${closed.length} closed ${closed.length === 1 ? "period" : "periods"}`}
          </button>
          {showClosed && list(closed)}
        </div>
      )}
      {open.length > 1 && <ApplyToAll reviewId={reviewId} plan={plan} />}
    </div>
  );
}

function ProgressLine({ r }: { r: ClassRow }) {
  const p = r.progress;
  if (p.activeStudents === 0) return <>No students yet</>;
  const parts = [
    `Average score now ${Math.round(p.averagePct)}%`,
    `${p.fullyMastered} of ${p.activeStudents} fully proficient`,
    p.notStarted > 0 ? `${p.notStarted} not started` : null,
    r.grades ? `${r.grades.finalized} of ${r.grades.eligible} grades finalized` : null,
  ];
  return <>{parts.filter(Boolean).join(" · ")}</>;
}

function ClassRowItem({
  href,
  practiceHref,
  reviewId,
  row: r,
  editing,
  onEdit,
}: {
  href: string;
  practiceHref: string;
  reviewId: string;
  row: ClassRow;
  editing: boolean;
  onEdit: () => void;
}) {
  return (
    <li className="px-5 py-4" data-testid="class-row">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={href}
              className="font-medium text-slate-900 hover:text-brand-700"
            >
              {r.label}
            </Link>
            <ModeBadge mode={r.mode} />
            {!r.live && <StatusBadge tone="slate">Closed</StatusBadge>}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Opens <LocalTime value={r.opensAt} /> ·{" "}
            {r.dueAt ? (
              <>
                {r.mode === "graded" ? "Deadline" : "Due"} <LocalTime value={r.dueAt} />
              </>
            ) : (
              "No due date"
            )}{" "}
            · {sheetTitles(r.referenceSheets)}
          </p>
          <p className="mt-0.5 text-sm text-slate-500">
            <ProgressLine r={r} />
          </p>
          {(r.live && r.missing.length > 0) || r.onWatch > 0 ? (
            <ul className="mt-1 space-y-0.5 text-sm text-amber-800">
              {r.live && r.missing.length > 0 && (
                <li>Missing skills from the practice: {r.missing.map((o) => o.title).join(", ")}</li>
              )}
              {r.onWatch > 0 && (
                <li>
                  {r.onWatch} {r.onWatch === 1 ? "student" : "students"} on the watch list
                </li>
              )}
            </ul>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href={href} className={secondaryButtonClass}>
            Open
          </Link>
          <button type="button" onClick={onEdit} className={secondaryButtonClass} aria-expanded={editing}>
            {editing ? "Done" : "Edit settings"}
          </button>
        </div>
      </div>
      {editing && <ClassSettings reviewId={reviewId} practiceHref={practiceHref} r={r} />}
    </li>
  );
}

function Section({ title, children, hint }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-slate-200 pt-4 first:border-t-0 first:pt-0">
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
      {hint && <p className="-mt-2 text-sm text-slate-500">{hint}</p>}
      {children}
    </section>
  );
}

function ClassSettings({ reviewId, practiceHref, r }: { reviewId: string; practiceHref: string; r: ClassRow }) {
  const act = (op: "archive" | "unarchive" | "delete") => assignmentAction.bind(null, op, r.id, r.classId, reviewId);
  return (
    <div className="mt-4 space-y-5 rounded-lg border border-slate-200 bg-slate-50 p-4" data-testid="class-settings">
      {r.live && (
        <>
          <Section title="Opens">
            {r.hasAttempts ? (
              <p className="text-sm text-slate-600">Students have started practicing, so the opening time is locked.</p>
            ) : (
              <AssignmentSettingsForm assignmentId={r.id} opensAt={r.opensAt} questionsPerAttempt={r.questionsPerAttempt} />
            )}
          </Section>

          {r.mode === "formative" ? (
            <Section title="Due date">
              <PracticeDueForm assignmentId={r.id} dueAt={r.dueAt} />
            </Section>
          ) : (
            <Section title="Deadline" hint="For the whole period. To extend for one student, open the period.">
              {r.gradesFinalized ? (
                <p className="text-sm text-slate-600">Grades have been finalized, so the deadline is locked.</p>
              ) : r.dueAt ? (
                <ExtendDeadlineForm assignmentId={r.id} dueAt={r.dueAt} />
              ) : null}
            </Section>
          )}

          <Section title="Reference sheets">
            <ReferenceSheetsForm assignmentId={r.id} allowed={r.referenceSheets} />
          </Section>

          <Section
            title="Skills"
            hint={
              r.mode === "formative"
                ? "You can add skills at any time. Removing is only possible before anyone has practiced."
                : "Skills can change only until a student starts practicing."
            }
          >
            <AssignmentObjectivesEditor
              classLabel={r.label}
              assignmentId={r.id}
              practiceHref={practiceHref}
              mode={r.mode}
              live={r.live}
              historyExists={r.hasHistory}
              studentsWithProgress={r.studentsWithProgress}
              objectives={r.objectives}
              addable={r.addable}
            />
          </Section>
        </>
      )}

      <Section title="Close or remove">
        <div className="flex flex-wrap items-center gap-3">
          {r.archived ? (
            <ActionButton action={act("unarchive")} label="Reopen" pendingLabel="Reopening…" tone="primary" />
          ) : r.live ? (
            <ActionButton
              action={act("archive")}
              label={`Close for ${r.label}`}
              pendingLabel="Closing…"
              confirmMessage={`Close this practice for ${r.label}? Students won't be able to practice it. They keep their history.`}
            />
          ) : (
            <p className="text-sm text-slate-600">The class itself is archived.</p>
          )}
          {!r.hasHistory && (
            <ActionButton
              action={act("delete")}
              label={`Remove from ${r.label}`}
              pendingLabel="Removing…"
              confirmMessage={`Remove this practice from ${r.label}? Nothing has happened there yet; its period settings are deleted.`}
              tone="danger"
            />
          )}
        </div>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Apply to all classes (design §2): preview, then one save per class.

type Kind = FormKind;

const kinds: { kind: Kind; label: string }[] = [
  { kind: "opens", label: "Opening time" },
  { kind: "due", label: "Due date (ungraded periods)" },
  { kind: "clear-due", label: "Remove the due date from all periods (ungraded periods)" },
  { kind: "extend", label: "Extend the deadline (graded periods)" },
  { kind: "sheets", label: "Reference sheets" },
];

const outcomeText: Record<ClassResult["outcome"], string> = {
  saved: "Saved",
  same: "Already set",
  skipped: "Skipped",
  failed: "Not saved",
};

function ApplyToAll({ reviewId, plan }: { reviewId: string; plan: PlanClass[] }) {
  const id = useId();
  const inBrowser = useInBrowser();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("opens");
  const [when, setWhen] = useState("");
  const [reason, setReason] = useState("");
  const [sheets, setSheets] = useState<SheetId[]>([]);
  const [results, setResults] = useState<ClassResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const iso = when ? localInputToIso(when) : "";
  const change = changeFromForm(kind, { when: iso, reason, sheets });
  const steps = change ? planChange(plan, change) : [];
  const toChange = steps.filter((s) => s.action === "change").length;

  const reset = (next: Kind) => {
    setKind(next);
    setWhen("");
    setReason("");
    setSheets([]);
    setResults(null);
    setError(null);
  };

  function apply() {
    if (!change || toChange === 0) return;
    setError(null);
    startTransition(async () => {
      const r = await applyToClasses(reviewId, change);
      if ("error" in r) setError(r.error);
      else setResults(r.results);
    });
  }

  if (!open) {
    return (
      <div className="border-t border-slate-100 px-5 py-4">
        <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}>
          Apply to all periods
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 border-t border-slate-100 px-5 py-4" data-testid="apply-to-all">
      <h3 className="text-sm font-semibold text-slate-900">Apply to all periods</h3>
      <div>
        <label htmlFor={`${id}-kind`} className="block text-sm font-medium text-slate-700">
          Change
        </label>
        <select
          id={`${id}-kind`}
          value={kind}
          onChange={(e) => reset(e.target.value as Kind)}
          className={`${inputClass} max-w-sm`}
        >
          {kinds.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </div>

      {kind === "clear-due" ? (
        <p className="text-sm text-slate-600">
          Ungraded periods will have no due date. Graded periods keep their deadlines.
        </p>
      ) : kind === "sheets" ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Reference sheets allowed</legend>
          {SHEETS.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={sheets.includes(s.id)}
                onChange={(e) => {
                  setResults(null);
                  setSheets((cur) => (e.target.checked ? [...cur, s.id] : cur.filter((x) => x !== s.id)));
                }}
                className="accent-brand-600"
              />
              {s.title}
            </label>
          ))}
        </fieldset>
      ) : inBrowser ? (
        <div className="space-y-3">
          <div>
            <label htmlFor={`${id}-when`} className="block text-sm font-medium text-slate-700">
              {kind === "opens" ? "Opens" : kind === "due" ? "Due" : "New deadline"}
            </label>
            <input
              id={`${id}-when`}
              type="datetime-local"
              value={when}
              onChange={(e) => {
                setResults(null);
                setWhen(e.target.value);
              }}
              className={`${inputClass} max-w-xs`}
            />
          </div>
          {kind === "extend" && (
            <div>
              <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-slate-700">
                Reason
              </label>
              <p className="mt-0.5 text-sm text-slate-500">
                Kept in each period&rsquo;s audit trail. Students never see it.
              </p>
              <input
                id={`${id}-reason`}
                type="text"
                maxLength={1000}
                value={reason}
                onChange={(e) => {
                  setResults(null);
                  setReason(e.target.value);
                }}
                className={inputClass}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="h-16" aria-busy="true" />
      )}

      {results ? (
        <ResultList results={results} />
      ) : (
        change && (
          <div>
            <p className="text-sm font-medium text-slate-700">Preview</p>
            <ul className="mt-1 space-y-1 text-sm" data-testid="apply-preview">
              {steps.map((s) => (
                <li key={s.assignmentId} className="flex flex-wrap gap-x-2">
                  <span className="font-medium text-slate-900">{s.label}:</span>
                  {s.action === "change" ? (
                    <span className="text-accent-700">will change</span>
                  ) : s.action === "same" ? (
                    <span className="text-slate-500">already set</span>
                  ) : (
                    <span className="text-amber-800">skipped. {s.reason}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {!results && (
          <button type="button" onClick={apply} disabled={pending || toChange === 0} aria-busy={pending} className={primaryButtonClass}>
            {pending ? "Saving…" : `Apply to ${toChange} ${toChange === 1 ? "period" : "periods"}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            reset("opens");
            setOpen(false);
          }}
          className={secondaryButtonClass}
        >
          {results ? "Done" : "Cancel"}
        </button>
      </div>
    </div>
  );
}

export function ResultList({ results }: { results: ClassResult[] }) {
  return (
    <ul role="status" className="space-y-1 text-sm" data-testid="class-results">
      {results.map((r, i) => (
        <li key={i} className="flex flex-wrap gap-x-2">
          <span className="font-medium text-slate-900">{r.label}:</span>
          <span
            className={
              r.outcome === "saved" ? "text-accent-700" : r.outcome === "failed" ? "text-red-700" : "text-slate-500"
            }
          >
            {outcomeText[r.outcome]}
            {r.reason ? `. ${r.reason}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
