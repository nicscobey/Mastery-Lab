"use client";

import { ActionButton } from "@/app/ui/action-button";
import { askConfirm } from "@/app/ui/confirm";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { useToast } from "@/app/ui/toast";
import { assignWords, type AssignRow } from "@/lib/assign-words";
import { unassignPeriods, unitHidden, type WorkKind } from "@/lib/unassign-actions";

// The last step of assigning, the same for practice, assessments, labs,
// videos and hand-ins (docs/safer-assign-design.md). No period starts ticked.
// The button says what it will do ("Open to Periods 3 and 5 now"), a missing
// due date is pointed out beside it, work that opens right away asks first,
// and Undo takes it back until a student starts.

/** Asks when any of the periods opens right away. True: go ahead. */
export async function okToAssign(rows: AssignRow[], where: { courseId: string; kind: WorkKind; itemId: string } | null, students: number | null = null): Promise<boolean> {
  const now = Date.now();
  if (!assignWords(rows, now).ask) return true;
  const hidden = where ? await unitHidden(where.courseId, where.kind, where.itemId).catch(() => false) : false;
  return askConfirm(assignWords(rows, now, { unitHidden: hidden, students }).ask!);
}

/** "Assigned to 2 periods · Undo". */
export function useAssignedToast(courseId: string, kind: WorkKind) {
  const toast = useToast();
  return (message: string, assignmentIds: string[]) =>
    toast({ message, undo: assignmentIds.length > 0 ? () => unassignPeriods(courseId, kind, assignmentIds) : undefined });
}

export function AssignButton({
  rows,
  now,
  blocked,
  busy,
  done = false,
  onAssign,
  where,
  students = null,
  testId = "assign-button",
}: {
  rows: AssignRow[];
  /** The clock the page was made with (ms). */
  now: number;
  /** Why it can't be assigned yet (the button is off), or null. */
  blocked: string | null;
  busy: boolean;
  /** It's assigned, and the page is catching up. */
  done?: boolean;
  onAssign: () => void;
  where: { courseId: string; kind: WorkKind; itemId: string };
  /** How many students get it; null: everyone in these periods. */
  students?: number | null;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={primaryButtonClass}
      disabled={busy || blocked !== null}
      title={blocked ?? undefined}
      onClick={async () => {
        if (await okToAssign(rows, where, students)) onAssign();
      }}
      data-testid={testId}
    >
      {busy ? (done ? "✓ Assigned" : "Assigning…") : assignWords(rows, now, { students }).button}
    </button>
  );
}

/** Points out periods with no due date. Nothing when every period has one. */
export function MissingDue({ rows, now }: { rows: AssignRow[]; now: number }) {
  const missing = assignWords(rows, now).missingDue;
  if (!missing) return null;
  return (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="missing-due">
      {missing}
    </p>
  );
}

/** Takes the work back from one period. Offered while nobody there has started. */
export function UnassignButton({ courseId, kind, assignmentId, label }: { courseId: string; kind: WorkKind; assignmentId: string; label: string }) {
  return (
    <ActionButton
      action={unassignPeriods.bind(null, courseId, kind, [assignmentId])}
      label="Unassign"
      pendingLabel="Unassigning…"
      confirmMessage={`Unassign ${label}? Nobody there has started it. Its dates there are removed.`}
    />
  );
}
