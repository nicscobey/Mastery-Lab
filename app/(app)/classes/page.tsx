import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ChevronRightIcon, PlusIcon } from "@/app/ui/icons";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge, StudentClassList, classLabel } from "@/app/ui/student-class-list";
import { requireUser } from "@/lib/auth";
import { getStudentClasses, getTeacherClasses } from "@/lib/classes";

export const metadata: Metadata = {
  title: "My Classes",
};

export default function ClassesPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ListSkeleton />}>
        <Classes />
      </Suspense>
    </main>
  );
}

async function Classes() {
  const user = await requireUser();
  return user.isTeacher ? <TeacherClasses userId={user.id} /> : <StudentClasses userId={user.id} />;
}

async function TeacherClasses({ userId }: { userId: string }) {
  const classes = await getTeacherClasses(userId);

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">My Classes</h1>
          <p className="mt-2 text-slate-600">
            Share a class&rsquo;s join code with your students so they can enroll.
          </p>
        </div>
        <Link href="/classes/new" className={`${primaryButtonClass} self-start sm:self-auto`}>
          <PlusIcon className="size-4" />
          New class
        </Link>
      </div>

      <Card className="mt-8">
        {classes.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            You don&rsquo;t have any classes yet. Create one to get a join code.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {classes.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/classes/${c.id}`}
                  className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{c.name}</p>
                    <p className="mt-0.5 truncate text-sm text-slate-500">
                      {[classLabel(c), `${c.activeStudents} ${c.activeStudents === 1 ? "student" : "students"}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {c.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
                    <ChevronRightIcon className="size-4 text-slate-400" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

async function StudentClasses({ userId }: { userId: string }) {
  const classes = await getStudentClasses(userId);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">My Classes</h1>
      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_18rem]">
        <Card title="Your classes">
          <StudentClassList classes={classes} />
        </Card>
        <Card className="self-start p-5">
          <h2 className="text-base font-semibold text-slate-900">Join a class</h2>
          <p className="mt-1 mb-4 text-sm text-slate-600">
            Enter the 8-character code from your teacher.
          </p>
          <JoinClassForm />
        </Card>
      </div>
    </>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading classes">
      <div className="h-8 w-48 rounded bg-slate-200/70" />
      <div className="mt-8 h-48 rounded-xl border border-slate-200 bg-white" />
    </div>
  );
}
