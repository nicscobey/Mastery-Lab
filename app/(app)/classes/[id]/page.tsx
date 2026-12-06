import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { CopyCode } from "@/app/ui/copy-code";
import { ConfirmButton, SubmitButton } from "@/app/ui/confirm-button";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge, classLabel } from "@/app/ui/student-class-list";
import { RenamePeriodForm } from "@/app/ui/course-forms";
import { requireUser } from "@/lib/auth";
import { formatSchoolYear } from "@/lib/school-year";
import {
  archivePeriod,
  removeStudent,
  reopenPeriod,
  restoreStudent,
  rotateJoinCode,
  setJoinCodeEnabled,
} from "@/lib/class-actions";
import { getStudentClasses, getTeacherClass, isUuid, type TeacherClassDetail } from "@/lib/classes";
import { getMyAssignments } from "@/lib/practice";
import { AssignmentCards } from "@/app/ui/student-home";
import { getAssignments } from "@/lib/reviews";
import { AssignmentList } from "@/app/ui/assignment-list";

export const metadata: Metadata = {
  title: "Class",
};

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export default function ClassPage({ params }: PageProps<"/classes/[id]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/classes" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; My Classes
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        {params.then(({ id }) => (
          <ClassDetail id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function ClassDetail({ id }: { id: string }) {
  const user = await requireUser();
  if (!user.isTeacher) return <StudentClassDetail userId={user.id} id={id} />;
  const detail = await getTeacherClass(user.id, id);
  if (!detail) notFound();
  const assignments = await getAssignments(user.id, { classId: detail.id });

  const period = detail.section?.trim() || null;
  const active = detail.roster.filter((s) => s.status === "active").length;

  return (
    <>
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
        title="Reviews"
        description="Add a published review to this class from the review's page."
        action={
          <Link href="/reviews" className="text-sm font-medium text-brand-700 hover:text-brand-800">
            Go to Reviews
          </Link>
        }
      >
        <AssignmentList assignments={assignments} show="review" />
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
    <div aria-busy="true" aria-label="Loading class">
      <div className="mt-4 h-8 w-56 rounded bg-slate-200/70" />
      <div className="mt-8 grid gap-6 md:grid-cols-[18rem_1fr]">
        <div className="h-56 rounded-xl border border-slate-200 bg-white" />
        <div className="h-56 rounded-xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}

// A student's view of one class: its live assignments (my_assignments only
// lists active enrollments and non-archived assignments).
async function StudentClassDetail({ userId, id }: { userId: string; id: string }) {
  if (!isUuid(id)) notFound();
  const [classes, assignments] = await Promise.all([getStudentClasses(userId), getMyAssignments()]);
  const c = classes.find((x) => x.id === id);
  if (!c) notFound();
  const mine = assignments.filter((a) => a.classId === c.id);
  const label = [c.teacherName, classLabel(c)].filter(Boolean).join(" · ");

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{c.name}</h1>
        {c.status === "removed" ? (
          <StatusBadge tone="slate">Removed</StatusBadge>
        ) : c.archived ? (
          <StatusBadge tone="slate">Archived</StatusBadge>
        ) : null}
      </div>
      {label && <p className="mt-1 text-slate-600">{label}</p>}

      <Card className="mt-8" title="Assignments">
        {c.status === "removed" ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            You&rsquo;re no longer in this class, so its assignments aren&rsquo;t available.
          </p>
        ) : (
          <AssignmentCards
            assignments={mine}
            emptyText="No assignments in this class yet. They'll appear here when your teacher assigns a review."
          />
        )}
      </Card>
    </>
  );
}
