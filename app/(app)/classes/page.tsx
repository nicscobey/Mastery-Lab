import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { MyClasses } from "@/app/ui/my-classes";
import { StudentClassList } from "@/app/ui/student-class-list";
import { requireUser } from "@/lib/auth";
import { getClassYears } from "@/lib/class-copy-data";
import { getStudentClasses, getTeacherCourses } from "@/lib/classes";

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
  return user.isTeacher ? <TeacherClasses userId={user.id} isAdmin={user.isAdmin} choose={choose} /> : <StudentClasses userId={user.id} testStudent={user.isTestStudent} />;
}

async function TeacherClasses({ userId, isAdmin, choose }: { userId: string; isAdmin: boolean; choose: string | null }) {
  const [courses, years] = await Promise.all([getTeacherCourses(userId), getClassYears()]);
  return (
    <>
      <PageTop>
        <h1 className="page-title">My Classes</h1>
      </PageTop>
      {choose && (
        <p role="status" className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
          {choose}
        </p>
      )}
      <MyClasses courses={courses} years={years} isAdmin={isAdmin} />
    </>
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
