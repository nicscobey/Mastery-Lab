import { classUnitsPath } from "@/lib/paths";
import { WayBack } from "@/app/ui/way";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MakePracticeDraft } from "@/app/ui/make-practice-draft";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassChoices } from "@/lib/class-content";

export const metadata: Metadata = {
  title: "New practice",
};

// "New practice" makes a draft and opens its page, the name ready to type
// (docs/one-page-builder-design.md §2, §3: no New page). ?unit=<id> (from
// + Add to unit) puts it there.
export default function NewPracticePage({ params, searchParams }: PageProps<"/classes/[id]/practice/new">) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <Suspense fallback={<div className="way-back" />}>
          {params.then(({ id }) => (
            <WayBack href={classUnitsPath(id)} label="Units" />
          ))}
        </Suspense>
        <h1 className="page-title">New practice</h1>
      </PageTop>
      <Suspense fallback={<p className="text-sm text-slate-600">Making a draft…</p>}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Make courseId={id} unitId={typeof query.unit === "string" ? query.unit : null} />
        ))}
      </Suspense>
    </main>
  );
}

// Students are sent back to Home; create_review also checks the role.
async function Make({ courseId, unitId }: { courseId: string; unitId: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const classes = await getClassChoices(teacherId);
  // Open classes only: archived ones can't take new practice.
  if (!classes.some((c) => c.id === courseId)) notFound();
  return <MakePracticeDraft courseId={courseId} unitId={unitId} />;
}
