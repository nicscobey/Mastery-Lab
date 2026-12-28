"use client";

import { useClassRole } from "@/app/ui/class-role";
import { Fragment, useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime, isoToLocalInput, localInputToIso, useInBrowser } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { WaiveLate } from "@/app/ui/waive-late";
import { deductionLabel } from "@/lib/late-policy";
import {
  acknowledgeFlag,
  adjustGrade,
  extendStudentDeadline,
  finalizeGrades,
  type FinalizeSummary,
  type FormState,
} from "@/lib/grading-actions";
import type { Gradebook as GradebookData, GradebookRow } from "@/lib/grading";

const pct = (n: number | null) => (n === null ? "—" : `${Number.isInteger(n) ? n : n.toFixed(2)}%`);

function Status({ row }: { row: GradebookRow }) {
  if (row.excused) return <StatusBadge tone="slate">Excused</StatusBadge>;
  if (row.status === "finalized") {
    if (row.flagged && !row.reviewed) return <StatusBadge tone="amber">Needs review</StatusBadge>;
    return <StatusBadge tone="accent">Finalized</StatusBadge>;
  }
  if (row.status === "not_due") return <StatusBadge tone="slate">Not due yet</StatusBadge>;
  if (row.status === "ready") return <StatusBadge tone="amber">Ready to finalize</StatusBadge>;
  return <StatusBadge tone="slate">Not graded</StatusBadge>;
}

function Message({ state }: { state: FormState }) {
  if (state?.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  return state?.saved ? (
    <p role="status" className="text-sm text-accent-700">
      Saved.
    </p>
  ) : null;
}

export function Gradebook({
  assignmentId,
  courseId,
  activityId,
  title,
  data,
}: {
  assignmentId: string;
  courseId: string;
  /** The practice's place in the class, for Excuse. */
  activityId: string | null;
  title: string;
  data: GradebookData;
}) {
  const { canEdit } = useClassRole();
  const [open, setOpen] = useState<{ studentId: string; panel: "extend" | "adjust" | "review" } | null>(null);
  const toggle = (studentId: string, panel: "extend" | "adjust" | "review") =>
    setOpen((o) => (o?.studentId === studentId && o.panel === panel ? null : { studentId, panel }));

  return (
    <div>
      {canEdit && <FinalizeBar assignmentId={assignmentId} data={data} />}
      <div className="overflow-x-auto">
        <table className="site-table w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-5 py-2.5">Student</th>
              <th scope="col" className="px-3 py-2.5">Deadline</th>
              <th scope="col" className="px-3 py-2.5 text-right">Best by deadline</th>
              <th scope="col" className="px-3 py-2.5 text-right">Grade</th>
              <th scope="col" className="px-3 py-2.5">Status</th>
              <th scope="col" className="px-5 py-2.5 text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <Fragment key={r.studentId}>
                <tr data-testid="grade-row">
                  <td className="px-5 py-3">
                    <span className={r.enrollment === "removed" ? "text-slate-500" : "font-medium text-slate-900"}>
                      {r.name}
                    </span>
                    {r.enrollment === "removed" && <span className="ml-2 text-xs text-slate-500">(removed)</span>}
                  </td>
                  <td className="px-3 py-3 text-slate-700">
                    {r.effectiveDueAt ? <LocalTime value={r.effectiveDueAt} /> : "—"}
                    {r.individualDeadline && (
                      <span className="ml-1.5 text-xs font-medium text-brand-700">extended</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-700 tabular-nums">{pct(r.bestPctBeforeDue)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {r.excused ? (
                      <span className="text-slate-600" data-testid="excused-score">{r.keptPct === null ? "Excused" : `Excused (scored ${pct(r.keptPct)})`}</span>
                    ) : r.gradePct === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <span className="font-semibold text-slate-900">
                        {pct(r.gradePct)}
                        {r.hasAdjustment && (
                          <span className="ml-1 text-xs font-normal text-slate-500">(was {pct(r.finalPct)})</span>
                        )}
                      </span>
                    )}
                    {!r.excused && (r.lateDeduction > 0 || r.late) && (
                      <span className="block text-xs font-medium words-late" data-testid="late-deduction">
                        {deductionLabel(r.lateDeduction) ?? "Late"}
                      </span>
                    )}
                    {!r.excused && r.lateWaived && <span className="block text-xs text-slate-500">Late deduction waived</span>}
                  </td>
                  <td className="px-3 py-3">
                    <Status row={r} />
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    {canEdit && (r.status === "not_due" || r.status === "ready") && r.enrollment === "active" && (
                      <button type="button" onClick={() => toggle(r.studentId, "extend")} className="rounded px-2 py-1 font-medium text-brand-700 hover:bg-brand-50">
                        Extend
                      </button>
                    )}
                    {r.status === "finalized" && (
                      <button type="button" onClick={() => toggle(r.studentId, "adjust")} className="rounded px-2 py-1 font-medium text-brand-700 hover:bg-brand-50">
                        Change grade
                      </button>
                    )}
                    {!r.excused && r.policyOn && (r.lateDeduction > 0 || r.lateWaived) && r.enrollment === "active" && (
                      <WaiveLate courseId={courseId} kind="practice" itemId={assignmentId} studentId={r.studentId} waived={r.lateWaived} />
                    )}
                    {activityId && r.enrollment === "active" && (
                      <ExcuseButton courseId={courseId} activityId={activityId} studentId={r.studentId} name={r.name} title={title} excused={r.excused} />
                    )}
                    {r.flagged && (
                      <button type="button" onClick={() => toggle(r.studentId, "review")} className="rounded px-2 py-1 font-medium text-amber-700 hover:bg-amber-50">
                        Review
                      </button>
                    )}
                  </td>
                </tr>
                {open?.studentId === r.studentId && (
                  <tr className="row-more">
                    <td colSpan={6} className="bg-slate-50 px-5 py-4">
                      {open.panel === "extend" && <ExtendPanel assignmentId={assignmentId} row={r} />}
                      {open.panel === "adjust" && <AdjustPanel assignmentId={assignmentId} row={r} />}
                      {open.panel === "review" && <ReviewPanel assignmentId={assignmentId} row={r} />}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {data.rows.length === 0 && <p className="px-5 py-5 text-sm text-slate-500">No students in this class yet.</p>}
    </div>
  );
}

function FinalizeBar({ assignmentId, data }: { assignmentId: string; data: GradebookData }) {
  const [pending, startTransition] = useTransition();
  const [summary, setSummary] = useState<FinalizeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { counts } = data;

  function run() {
    setError(null);
    startTransition(async () => {
      const r = await finalizeGrades(assignmentId);
      if (r.ok) setSummary(r.summary);
      else setError(r.error);
    });
  }

  return (
    <div className="space-y-3 px-5 py-4">
      <p className="text-sm text-slate-600">
        Each grade is the student&rsquo;s best score reached by their due time, re-checked against the answer keys
        when you finalize. Finalized grades don&rsquo;t change; you can adjust one with a reason.
      </p>
      <p className="text-sm text-slate-700" data-testid="grade-counts">
        {counts.finalized} finalized · {counts.ready} ready to finalize · {counts.notDue} not due yet
        {counts.unreviewed > 0 && <> · <span className="font-medium text-amber-700">{counts.unreviewed} need review</span></>}
      </p>
      <button type="button" onClick={run} disabled={pending || counts.ready === 0} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Finalizing…" : counts.ready === 0 ? "Nothing to finalize" : `Finalize ${counts.ready} ${counts.ready === 1 ? "grade" : "grades"}`}
      </button>
      {summary && (
        <p role="status" className="rounded-lg bg-accent-50 px-3 py-2 text-sm text-accent-800" data-testid="finalize-summary">
          Finalized {summary.finalized}.{summary.pending > 0 && ` ${summary.pending} not due yet.`}
          {summary.ineligible > 0 && ` ${summary.ineligible} not enrolled while this practice was open, so not graded.`}
          {summary.mismatches > 0 && ` ${summary.mismatches} flagged for review.`}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function ExtendPanel({ assignmentId, row }: { assignmentId: string; row: GradebookRow }) {
  const id = useId();
  const inBrowser = useInBrowser();
  const [state, action, pending] = useActionState(
    extendStudentDeadline.bind(null, assignmentId, row.studentId),
    undefined,
  );
  const [local, setLocal] = useState(() => isoToLocalInput(row.effectiveDueAt));
  const [reason, setReason] = useState("");
  if (!inBrowser) return null;
  return (
    <form action={action} className="grid max-w-2xl gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
      <div>
        <label htmlFor={`${id}-due`} className="block text-xs font-medium text-slate-600">
          New deadline for {row.name}
        </label>
        <input id={`${id}-due`} type="datetime-local" required value={local} onChange={(e) => setLocal(e.target.value)} className={`${inputClass} mt-1`} />
        <input type="hidden" name="dueAt" value={localInputToIso(local)} />
      </div>
      <div>
        <label htmlFor={`${id}-reason`} className="block text-xs font-medium text-slate-600">
          Reason (only you see it)
        </label>
        <input id={`${id}-reason`} name="reason" required maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputClass} mt-1`} />
      </div>
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Extend"}
      </button>
      <div className="sm:col-span-3">
        <Message state={state} />
      </div>
    </form>
  );
}

function AdjustPanel({ assignmentId, row }: { assignmentId: string; row: GradebookRow }) {
  const id = useId();
  const [state, action, pending] = useActionState(adjustGrade.bind(null, assignmentId, row.studentId, false), undefined);
  const [clearState, clearAction, clearing] = useActionState(adjustGrade.bind(null, assignmentId, row.studentId, true), undefined);
  const [value, setValue] = useState(row.gradePct === null ? "" : String(row.gradePct));
  const [reason, setReason] = useState("");
  const [explanation, setExplanation] = useState(row.studentExplanation ?? "");

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-slate-600">
        Finalized grade: <strong>{pct(row.finalPct)}</strong>
        {row.hasAdjustment && (
          <>
            {" "}
            · adjusted to <strong>{pct(row.adjustedPct)}</strong>
            {row.internalReason && <> (your reason: &ldquo;{row.internalReason}&rdquo;)</>}
          </>
        )}
      </p>
      <form action={action} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <div>
            <label htmlFor={`${id}-pct`} className="block text-xs font-medium text-slate-600">
              New grade (%)
            </label>
            <input id={`${id}-pct`} name="pct" type="number" min={0} max={100} step="0.01" required value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} mt-1`} />
          </div>
          <div>
            <label htmlFor={`${id}-reason`} className="block text-xs font-medium text-slate-600">
              Reason (only you see it)
            </label>
            <input id={`${id}-reason`} name="reason" required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputClass} mt-1`} />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-explanation`} className="block text-xs font-medium text-slate-600">
            Note to the student (optional; they&rsquo;ll see it with their grade)
          </label>
          <input id={`${id}-explanation`} name="explanation" maxLength={2000} value={explanation} onChange={(e) => setExplanation(e.target.value)} className={`${inputClass} mt-1`} />
        </div>
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Save grade"}
        </button>
        <Message state={state} />
      </form>
      {row.hasAdjustment && (
        <form action={clearAction} className="space-y-2 border-t border-slate-200 pt-3">
          <input type="hidden" name="reason" value={reason || "Adjustment removed"} />
          <p className="text-sm text-slate-600">Or go back to the finalized grade ({pct(row.finalPct)}).</p>
          <button type="submit" disabled={clearing} className={secondaryButtonClass}>
            {clearing ? "Removing…" : "Remove adjustment"}
          </button>
          <Message state={clearState} />
        </form>
      )}
    </div>
  );
}

function ReviewPanel({ assignmentId, row }: { assignmentId: string; row: GradebookRow }) {
  const id = useId();
  const [state, action, pending] = useActionState(acknowledgeFlag.bind(null, assignmentId, row.studentId), undefined);
  const [note, setNote] = useState("");
  const kinds = [...new Set(row.discrepancies.map((d) => d.detail))];
  return (
    <div className="max-w-2xl space-y-3">
      <p className="text-sm text-slate-700">
        When this grade was finalized, re-checking {row.name}&rsquo;s answers found {row.discrepancies.length}{" "}
        {row.discrepancies.length === 1 ? "difference" : "differences"} from what was stored during practice. The grade
        uses the re-checked values.
      </p>
      <ul className="list-disc pl-5 text-sm text-slate-600">
        {kinds.map((k) => (
          <li key={k}>{k}</li>
        ))}
      </ul>
      {row.reviews.length > 0 && (
        <div className="text-sm text-slate-600">
          <p className="font-medium text-slate-700">Your review notes</p>
          <ul className="mt-1 space-y-1">
            {row.reviews.map((r, i) => (
              <li key={i}>
                &ldquo;{r.note}&rdquo; · <LocalTime value={r.reviewedAt} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <form action={action} className="space-y-2">
        <label htmlFor={`${id}-note`} className="block text-xs font-medium text-slate-600">
          What did you check? (only you see it)
        </label>
        <input id={`${id}-note`} name="note" required maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
          {pending ? "Saving…" : "Mark as reviewed"}
        </button>
        <Message state={state} />
      </form>
    </div>
  );
}
