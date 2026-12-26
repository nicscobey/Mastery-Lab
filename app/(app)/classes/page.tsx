import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { MyClasses } from "@/app/ui/my-classes";
import { HomePanel } from "@/app/ui/home/panels";
import { PastClasses } from "@/app/ui/past-classes";
import { StudentClassList } from "@/app/ui/student-class-list";
import { requireUser } from "@/lib/auth";
import { AddedNotice, SharedClassCard } from "@/app/ui/shared-classes";
import { getSharedClasses } from "@/lib/class-staff-data";
import { getMyClassGrades } from "@/lib/class-grade-data";
import { getClassYears } from "@/lib/class-copy-data";
import { getStudentClasses, getTeacherCourses } from "@/lib/classes";
import { asTeacherCourse } from "@/lib/my-classes";
import { classPath } from "@/lib/paths";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";
import { schoolsWaiting } from "@/lib/school-actions";
import { count, type MySchool } from "@/lib/schools";
import { inUse } from "@/lib/student-pages-data";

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
  return user.isTeacher ? <TeacherClasses userId={user.id} other={user.schools.length > 1 ? user.schools.filter((s) => s.id !== user.school?.id) : []} isAdmin={user.isAdmin} canMake={user.teachersMakeClasses} choose={choose} /> : <StudentClasses userId={user.id} testStudent={user.isTestStudent} />;
}

/** Work waiting where they aren't right now, so changing schools never hides it. */
async function WaitingElsewhere({ schools }: { schools: MySchool[] }) {
  const waiting = await schoolsWaiting();
  return schools
    .filter((s) => waiting[s.id] > 0)
    .map((s) => (
      <p key={s.id} className="mb-4 rounded-lg border border-itemline bg-white px-4 py-3 text-sm" data-testid="waiting-elsewhere">
        {count(waiting[s.id], "hand-in")} to grade at {s.name || "your other school"}. Change schools with “Schools” in the menu.
      </p>
    ));
}

async function TeacherClasses({ userId, other, isAdmin, canMake, choose }: { userId: string; other: MySchool[]; isAdmin: boolean; canMake: boolean; choose: string | null }) {
  const [courses, years, shared] = await Promise.all([getTeacherCourses(userId), getClassYears(), getSharedClasses()]);
  // Past ones are with the other past classes.
  const sharedNow = shared.filter((c) => !c.closedAt && c.schoolYear >= years.current);
  return (
    <>
      <PageTop>
        <h1 className="page-title">My Classes</h1>
      </PageTop>
      {other.length > 0 && (
        <Suspense>
          <WaitingElsewhere schools={other} />
        </Suspense>
      )}
      {choose && (
        <p role="status" className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
          {choose}
        </p>
      )}
      {shared
        .filter((c) => !c.told)
        .map((c) => (
          <div key={c.id} className="mb-4">
            <AddedNotice course={c} />
          </div>
        ))}
      <MyClasses courses={[...courses, ...shared.map(asTeacherCourse)]} years={years} isAdmin={isAdmin} canMake={canMake}>
        {sharedNow.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-base font-bold text-navy">Classes you share</h2>
            {sharedNow.map((c) => (
              <SharedClassCard key={c.id} course={c} />
            ))}
          </section>
        )}
      </MyClasses>
    </>
  );
}

async function StudentClasses({ userId, testStudent }: { userId: string; testStudent: boolean }) {
  const [classes, grades] = await Promise.all([getStudentClasses(userId), getMyClassGrades()]);
  const thisYear = schoolYearFor(new Date());
  const now = classes.filter((c) => inUse(c.schoolYear, c.closedAt));
  const past = classes.filter((c) => !inUse(c.schoolYear, c.closedAt));

  return (
    <>
      <PageTop>
        <h1 className="page-title">Classes</h1>
      </PageTop>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <HomePanel title={`${formatSchoolYear(thisYear)} · This year`} testId="classes-now">
            <StudentClassList classes={now} grades={grades} />
          </HomePanel>
          <PastClasses
            title="Past years"
            note="Look back at anything you did: your work, your teacher’s notes and your grades."
            classes={past.map((c) => ({
              id: c.id,
              courseId: c.courseId,
              name: c.name,
              teacher: c.teacherName,
              period: c.section,
              schoolYear: c.schoolYear ?? thisYear,
              href: classPath(c.courseId),
              note: c.status === "removed" ? "Removed" : c.archived ? "Archived" : undefined,
            }))}
            grades={grades}
          />
        </div>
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
