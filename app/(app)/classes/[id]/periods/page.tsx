import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { AddPeriodForm, RenamePeriodForm } from "@/app/ui/course-forms";
import { StatusBadge } from "@/app/ui/student-class-list";
import { requireClassTeacher } from "@/lib/class-access";
import { archivePeriod, reopenPeriod } from "@/lib/class-actions";
import { getClassYears } from "@/lib/class-copy-data";
import { getClassFrame, type ClassPeriod } from "@/lib/class-content";
import { askWho } from "@/lib/my-classes";
import { classPath, classStudentsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Manage periods",
};

// Manage periods (docs/redesign-phase-4-plan.md §3): add, rename, archive and
// reopen a class's periods in one place.
export default function ManagePeriodsPage({ params }: PageProps<"/classes/[id]/periods">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>{params.then(({ id }) => <ManagePeriods courseId={id} />)}</Suspense>
    </main>
  );
}

async function ManagePeriods({ courseId }: { courseId: string }) {
  const { user, teacherId, access } = await requireClassTeacher(courseId, "settings");
  const content = await getClassFrame(teacherId, courseId);
  if (!content || content.course.closedAt) notFound();
  const admins = askWho((await getClassYears()).admins);
  const open = content.periods.filter((p) => !p.archived);
  const archived = content.periods.filter((p) => p.archived);

  return (
    <div className="space-y-6">
      <PageTop>
        <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
          <Link href={classPath(courseId)} className="font-medium text-slate-600 hover:text-slate-900">
            {content.course.name}
          </Link>
          {" / "}
          <Link href={classStudentsPath(courseId)} className="font-medium text-slate-600 hover:text-slate-900">
            Students
          </Link>
          {" / "}
          <span className="text-slate-700">Manage periods</span>
        </nav>
        <h1 className="page-title">Manage periods</h1>
      </PageTop>

      <Card title="Periods" description="Each period has its own roster and class code.">
        {open.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">No open periods.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {open.map((p) => (
              <PeriodRow key={p.id} courseId={courseId} period={p} canArchive={access.isMain} />
            ))}
          </ul>
        )}
      </Card>

      {!content.course.archived && (
        <Card title="Add a period">
          <div className="px-5 py-4">
            {user.isAdmin ? <AddPeriodForm courseId={courseId} /> : <p className="text-sm">Only your school’s admin can add a period to a class.{admins && <> Ask <b>{admins}</b>.</>}</p>}
          </div>
        </Card>
      )}

      {archived.length > 0 && (
        <Card title="Archived periods" description="Students can't join or practice in them. Their work is kept.">
          <ul className="divide-y divide-slate-100">
            {archived.map((p) => (
              <PeriodRow key={p.id} courseId={courseId} period={p} canArchive={access.isMain} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function PeriodRow({ courseId, period: p, canArchive }: { courseId: string; period: ClassPeriod; canArchive: boolean }) {
  return (
    <li aria-label={p.label} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900">{p.label}</span>
          {p.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
        </div>
        <Link href={classStudentsPath(courseId, p.id)} className="text-sm text-brand-700 hover:text-brand-800">
          {p.activeStudents} {p.activeStudents === 1 ? "student" : "students"}
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {!p.archived && <RenamePeriodForm periodId={p.id} label={p.label} />}
        {!canArchive ? null : p.archived ? (
          <ActionButton action={reopenPeriod.bind(null, p.id)} label="Reopen" pendingLabel="Reopening…" tone="primary" />
        ) : (
          <ActionButton
            action={archivePeriod.bind(null, p.id)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmMessage={`Archive ${p.label}? Students can't join or practice in it, and it moves to Archived periods. Their work is kept, and you can reopen it later.`}
          />
        )}
      </div>
    </li>
  );
}
