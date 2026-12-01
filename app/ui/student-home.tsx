import Link from "next/link";
import { Card } from "@/app/ui/card";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { StudentClassList } from "@/app/ui/student-class-list";
import { getStudentClasses } from "@/lib/classes";

// Rendered inside the dashboard's <Suspense> boundary.
export async function StudentHome({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const classes = await getStudentClasses(userId);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
        Welcome, {displayName}
      </h1>
      <p className="mt-2 max-w-xl text-slate-600">
        Your classes are below. Practice reviews will appear here once your
        teachers assign them.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card title="Your classes">
          <StudentClassList classes={classes} />
        </Card>

        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="text-base font-semibold text-slate-900">Join a class</h2>
            <p className="mt-1 mb-4 text-sm text-slate-600">
              Enter the 8-character code from your teacher.
            </p>
            <JoinClassForm />
          </Card>
          <Card className="p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Are you a teacher?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Teacher accounts are by invitation. If you received an invitation
              code, redeem it to unlock teacher tools.
            </p>
            <Link
              href="/invite"
              className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:text-indigo-800"
            >
              Redeem a teacher invitation &rarr;
            </Link>
          </Card>
        </div>
      </div>
    </>
  );
}
