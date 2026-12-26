import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GoToSchool } from "@/app/ui/go-to-school";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import { requireTeacher } from "@/lib/auth";
import { classPath } from "@/lib/paths";
import { getClassElsewhere } from "@/lib/schools-data";
import { isUuid } from "@/lib/classes";

export const metadata: Metadata = { title: "At your other school" };

// A link to a class of theirs at the school they aren't in right now
// (docs/many-schools-design.md).
export default function OtherSchoolPage({ params }: PageProps<"/other-school/[classId]">) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 sm:px-6">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ classId }) => (
          <Elsewhere classId={classId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Elsewhere({ classId }: { classId: string }) {
  const user = await requireTeacher();
  const found = isUuid(classId) ? await getClassElsewhere(classId) : null;
  // Already changed schools, or never theirs: the class's own page says which.
  if (!found) redirect(isUuid(classId) ? classPath(classId) : "/classes");
  return (
    <>
      <PageTop>
        <h1 className="page-title">{found.className} is at {found.school.name || "your other school"}</h1>
      </PageTop>
      <p className="text-slate-600">{user.school?.name ? `You’re in ${user.school.name} now. ` : ""}Change schools to open it.</p>
      <GoToSchool schoolId={found.school.id} name={found.school.name || "your other school"} to={classPath(classId)} />
    </>
  );
}
