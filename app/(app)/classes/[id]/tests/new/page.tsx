import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { NewTestForm } from "@/app/ui/test-builder";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "New test",
};

// New test (quiz or test) in this class; ?unit=<id> (from + Add to unit) puts it there.
export default function NewTestPage({ params, searchParams }: PageProps<"/classes/[id]/tests/new">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New test</h1>
      <p className="mt-2 text-slate-600">Next you&rsquo;ll add its questions.</p>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <TeacherForm courseId={id} unitId={typeof query.unit === "string" ? query.unit : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function TeacherForm({ courseId, unitId }: { courseId: string; unitId: string | null }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  // Open classes only: archived ones can't take new tests.
  if (!content || content.course.archived) notFound();
  const unit = content.units.find((u) => u.id === unitId) ?? null;
  return (
    <Card className="mt-6 p-6">
      <p className="mb-5 text-sm text-slate-600">
        In {content.course.name} · {unit?.title ?? "No unit"}
      </p>
      <NewTestForm courseId={courseId} unitId={unit?.id ?? null} cancelHref={classUnitsPath(courseId)} />
    </Card>
  );
}
