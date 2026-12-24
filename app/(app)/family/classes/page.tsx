import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { lastStudent } from "@/lib/observed-student";
import { observedPath } from "@/lib/paths";

/** "Classes" in an observer's menu: the classes of the student they looked at last. */
export default function ObservedClassesEntry() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Go />
      </Suspense>
    </main>
  );
}

async function Go(): Promise<never> {
  await requireUser();
  const student = await lastStudent();
  redirect(student ? observedPath(student.id, "classes") : "/family");
}
