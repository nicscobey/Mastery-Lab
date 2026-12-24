import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ChevronRightIcon, PlusIcon } from "@/app/ui/icons";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { CourseActions } from "@/app/ui/course-forms";
import { StatusBadge, StudentClassList } from "@/app/ui/student-class-list";
import { requireUser } from "@/lib/auth";
import { getStudentClasses, getTeacherCourses, type TeacherCourse } from "@/lib/classes";
import { AddedNotice, SharedClassCard } from "@/app/ui/shared-classes";
import { getSharedClasses } from "@/lib/class-staff-data";
import { classPath, classStudentsPath, classUnitsPath } from "@/lib/paths";
import { formatSchoolYear, subjectLabel } from "@/lib/school-year";

export const metadata: Metadata = {
  title: "My Classes",
};

const chooseNotes: Record<string, string> = {
  practice: "Choose a class first: practice is made inside a class, from its Units tab.",
  skill: "Choose a class first: skills are made inside a class, from its Units tab.",
  import: "Choose a class first: open a skill in it, or its Units tab, to import from Canvas.",
  lab: "Labs are in each class now. Open a class, then + New → Lab.",
};

// ?choose=practice|skill|import: an old "new" link sent the teacher here to pick a class.
export default function ClassesPage({ searchParams }: PageProps<"/classes">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((query) => (
          <Classes choose={typeof query.choose === "string" ? (chooseNotes[query.choose] ?? null) : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Classes({ choose }: { choose: string | null }) {
  const user = await requireUser();
  return user.isTeacher ? <TeacherClasses userId={user.id} choose={choose} /> : <StudentClasses userId={user.id} testStudent={user.isTestStudent} />;
}

async function TeacherClasses({ userId, choose }: { userId: string; choose: string | null }) {
  const [courses, shared] = await Promise.all([getTeacherCourses(userId), getSharedClasses()]);
  const open = courses.filter((c) => !c.archived);
  const archived = courses.filter((c) => c.archived);

  return (
    <>
      <PageTop>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="page-title">My Classes</h1>
            <p className="mt-2 text-slate-600">
              Each class has its periods. Share a period&rsquo;s join code with its students so they can enroll.
            </p>
          </div>
          <Link href="/classes/new" className={`${primaryButtonClass} self-start sm:self-auto`}>
            <PlusIcon className="size-4" />
            New class
          </Link>
        </div>
      </PageTop>

      {choose && (
        <p role="status" className="mt-6 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
          {choose}
        </p>
      )}

      {shared.filter((c) => !c.told).map((c) => <AddedNotice key={c.id} course={c} />)}

      {courses.length === 0 && shared.length > 0 ? null : courses.length === 0 ? (
        <Card className="mt-8">
          <p className="px-5 py-6 text-sm text-slate-500">
            You don&rsquo;t have any classes yet. Create one, with a period for each group you teach.
          </p>
        </Card>
      ) : (
        <div className="mt-8 space-y-6">
          {shared.length > 0 && <h2 className="text-base font-bold text-navy">Your classes</h2>}
          {open.map((c) => (
            <CourseCard key={c.id} course={c} all={courses} />
          ))}
          {archived.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-sm font-medium text-slate-600 hover:text-slate-900">
                {archived.length} archived {archived.length === 1 ? "class" : "classes"}
              </summary>
              <div className="mt-4 space-y-6">
                {archived.map((c) => (
                  <CourseCard key={c.id} course={c} all={courses} />
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {shared.length > 0 && (
        <div className="mt-8 space-y-6">
          <h2 className="text-base font-bold text-navy">Classes you share</h2>
          {shared.map((c) => (
            <SharedClassCard key={c.id} course={c} />
          ))}
        </div>
      )}
    </>
  );
}

function CourseCard({ course: c, all }: { course: TeacherCourse; all: TeacherCourse[] }) {
  const targets = all
    .filter((o) => o.id !== c.id && !o.archived && !o.handedOver && !c.handedOver && o.schoolYear === c.schoolYear)
    .map((o) => ({ id: o.id, name: o.name }));
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4" data-testid="course-card">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              <Link href={classPath(c.id)} className="hover:text-brand-700">
                {c.name}
              </Link>
            </h2>
            {c.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
          </div>
          <p className="mt-0.5 text-sm text-slate-500">
            {[
              subjectLabel(c.subject),
              formatSchoolYear(c.schoolYear),
              `${c.periods.length} ${c.periods.length === 1 ? "period" : "periods"}`,
              `${c.activeStudents} ${c.activeStudents === 1 ? "student" : "students"}`,
            ].join(" · ")}
          </p>
          <p className="mt-1.5 flex gap-4 text-sm font-medium">
            <Link href={classPath(c.id)} className="text-brand-700 hover:text-brand-800">
              Dashboard
            </Link>
            <Link href={classUnitsPath(c.id)} className="text-brand-700 hover:text-brand-800">
              Units
            </Link>
          </p>
        </div>
        <CourseActions
          course={{ id: c.id, name: c.name, subject: c.subject, schoolYear: c.schoolYear, color: c.color, runs: c.runs, archived: c.archived }}
          mergeTargets={targets}
        />
      </div>
      {c.periods.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">No periods.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {c.periods.map((p) => (
            <li key={p.id}>
              <Link href={classStudentsPath(c.id, p.id)} className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-slate-50">
                <span className="min-w-0">
                  <span className="font-medium text-slate-900">{p.label}</span>
                  <span className="text-sm text-slate-500">
                    {" "}
                    · {p.activeStudents} {p.activeStudents === 1 ? "student" : "students"}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  {p.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
                  <ChevronRightIcon className="size-4 text-slate-400" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function StudentClasses({ userId, testStudent }: { userId: string; testStudent: boolean }) {
  const classes = await getStudentClasses(userId);

  return (
    <>
      <PageTop>
        <h1 className="page-title">My Classes</h1>
      </PageTop>
      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_18rem]">
        <Card title="Your classes">
          <StudentClassList classes={classes} />
        </Card>
        {!testStudent && (
          <Card className="self-start p-5">
            <h2 className="text-base font-semibold text-slate-900">Join a class</h2>
            <p className="mt-1 mb-4 text-sm text-slate-600">
              Enter the 8-character code from your teacher.
            </p>
            <JoinClassForm />
          </Card>
        )}
      </div>
    </>
  );
}
