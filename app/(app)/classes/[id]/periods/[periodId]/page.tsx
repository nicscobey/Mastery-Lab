import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssignmentList } from "@/app/ui/assignment-list";
import { Card } from "@/app/ui/card";
import { ConfirmButton, SubmitButton } from "@/app/ui/confirm-button";
import { CopyCode } from "@/app/ui/copy-code";
import { RenamePeriodForm } from "@/app/ui/course-forms";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge } from "@/app/ui/student-class-list";
import { requireTeacher } from "@/lib/auth";
import {
  archivePeriod,
  removeStudent,
  reopenPeriod,
  restoreStudent,
  rotateJoinCode,
  setJoinCodeEnabled,
} from "@/lib/class-actions";
import { findTeacherClass } from "@/lib/class-content";
import { getTeacherClass, type TeacherClassDetail } from "@/lib/classes";
import { classPath, classUnitsPath, periodPath } from "@/lib/paths";
import { getAssignments } from "@/lib/reviews";
import { formatSchoolYear } from "@/lib/school-year";

export const metadata: Metadata = {
  title: "Period",
};

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

// One period of a class: its join code, roster and practice
// (docs/navigation-redesign-tech.md §3.1). Moves to the Students tab in phase 4.
export default function PeriodPage({ params }: PageProps<"/classes/[id]/periods/[periodId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<DetailSkeleton />}>
        {params.then(({ id, periodId }) => (
          <PeriodDetail courseId={id} periodId={periodId} />
        ))}
      </Suspense>
    </main>
  );
}

async function PeriodDetail({ courseId, periodId }: { courseId: string; periodId: string }) {
  const user = await requireTeacher();
  const found = await findTeacherClass(user.id, periodId);
  if (!found || found.kind !== "period") notFound();
  if (found.courseId !== courseId) redirect(periodPath(found.courseId, periodId));
  const detail = await getTeacherClass(user.id, periodId);
  if (!detail) notFound();
  const assignments = await getAssignments(user.id, { classId: detail.id });

  const period = detail.section?.trim() || null;
  const active = detail.roster.filter((s) => s.status === "active").length;

  return (
    <>
      <Link href={classPath(courseId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; {detail.name}
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {period ? `${detail.name} · ${period}` : detail.name}
        </h1>
        {detail.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 text-slate-600">
        {detail.schoolYear && <span>{formatSchoolYear(detail.schoolYear)}</span>}
        {!detail.archived && <RenamePeriodForm periodId={detail.id} label={period ?? detail.name} />}
        {detail.archived ? (
          <ActionButton
            action={reopenPeriod.bind(null, detail.id)}
            label="Reopen"
            pendingLabel="Reopening…"
            tone="primary"
          />
        ) : (
          <ActionButton
            action={archivePeriod.bind(null, detail.id)}
            label="Archive period"
            pendingLabel="Archiving…"
            confirmMessage={`Archive ${period ?? detail.name}? Students can't join or practice in it, and it moves to the archived list. You can reopen it later.`}
          />
        )}
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-[18rem_1fr]">
        <JoinCodeCard detail={detail} />
        <Card
          title="Students"
          description={`${active} enrolled${
            detail.roster.length > active ? `, ${detail.roster.length - active} removed` : ""
          }`}
        >
          <Roster detail={detail} />
        </Card>
      </div>

      <Card
        className="mt-6"
        title="Practice"
        description="Give a practice to this period from the practice's page."
        action={
          <Link href={classUnitsPath(courseId)} className="text-sm font-medium text-brand-700 hover:text-brand-800">
            Go to Units
          </Link>
        }
      >
        <AssignmentList courseId={courseId} assignments={assignments} show="review" />
      </Card>
    </>
  );
}

function JoinCodeCard({ detail }: { detail: TeacherClassDetail }) {
  const code = detail.joinCode;
  const expired = code?.expiresAt ? new Date(code.expiresAt) <= new Date() : false;
  const usable = Boolean(code?.enabled && !expired && !detail.archived);

  return (
    <Card className="self-start p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Join code</h2>
        {usable ? (
          <StatusBadge tone="accent">On</StatusBadge>
        ) : (
          <StatusBadge tone="slate">{expired ? "Expired" : "Off"}</StatusBadge>
        )}
      </div>
      {code ? (
        <CopyCode code={code.code} testId="join-code" muted={!usable} className="mt-4" />
      ) : (
        <p className="mt-4 text-sm text-slate-500">This class has no join code.</p>
      )}
      <p className="mt-3 text-sm text-slate-600">
        {detail.archived
          ? "Archived classes can't be joined."
          : usable
            ? "Students enter this code on their home page to join."
            : "Students can't join with this code until you turn it on."}
      </p>

      {code && !detail.archived && (
        <div className="mt-4 flex flex-wrap gap-2">
          <form action={setJoinCodeEnabled.bind(null, detail.id, !code.enabled)}>
            <SubmitButton pendingLabel="Saving…" className={secondaryButtonClass}>
              {code.enabled ? "Turn off" : "Turn on"}
            </SubmitButton>
          </form>
          <form action={rotateJoinCode.bind(null, detail.id)}>
            <ConfirmButton
              confirmMessage="Replace the join code? The current code will stop working. Students already in the class stay enrolled."
              pendingLabel="Replacing…"
              className={secondaryButtonClass}
            >
              New code
            </ConfirmButton>
          </form>
        </div>
      )}
    </Card>
  );
}

function Roster({ detail }: { detail: TeacherClassDetail }) {
  if (detail.roster.length === 0) {
    return (
      <p className="px-5 py-6 text-sm text-slate-500">
        No students yet. Share the join code to get started.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {detail.roster.map((student) => (
        <li
          key={student.studentId}
          className="flex items-center justify-between gap-4 px-5 py-3"
        >
          <div className="min-w-0">
            <p
              className={`truncate font-medium ${
                student.status === "removed" ? "text-slate-500" : "text-slate-900"
              }`}
            >
              {student.displayName}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {student.status === "removed" && student.removedAt
                ? `Removed ${dateFormat.format(new Date(student.removedAt))}`
                : `Joined ${dateFormat.format(new Date(student.joinedAt))}`}
            </p>
          </div>
          {student.status === "active" ? (
            <form action={removeStudent.bind(null, detail.id, student.studentId)}>
              <ConfirmButton
                confirmMessage={`Remove ${student.displayName} from ${detail.name}? Any practice they have in progress ends. They keep their history, and you can add them back later.`}
                pendingLabel="Removing…"
                className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50"
              >
                Remove
              </ConfirmButton>
            </form>
          ) : detail.archived ? (
            <StatusBadge tone="slate">Removed</StatusBadge>
          ) : (
            <form action={restoreStudent.bind(null, detail.id, student.studentId)}>
              <SubmitButton
                pendingLabel="Restoring…"
                className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"
              >
                Add back
              </SubmitButton>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading period">
      <div className="h-4 w-32 rounded bg-slate-200/70" />
      <div className="mt-4 h-8 w-56 rounded bg-slate-200/70" />
      <div className="mt-8 grid gap-6 md:grid-cols-[18rem_1fr]">
        <div className="h-56 rounded-xl border border-slate-200 bg-white" />
        <div className="h-56 rounded-xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}
