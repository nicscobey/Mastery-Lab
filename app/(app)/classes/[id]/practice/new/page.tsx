import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ReviewForm } from "@/app/ui/review-form";
import { requireTeacher } from "@/lib/auth";
import { getClassChoices } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "New practice",
};

// New practice in this class; ?unit=<id> (from + New in a unit) puts it there.
export default function NewPracticePage({ params, searchParams }: PageProps<"/classes/[id]/practice/new">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New practice</h1>
      <p className="mt-2 text-slate-600">Next you&rsquo;ll choose its skills.</p>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <TeacherForm courseId={id} unitId={typeof query.unit === "string" ? query.unit : null} />
        ))}
      </Suspense>
    </main>
  );
}

// Students are sent back to Home; create_review also checks the role.
async function TeacherForm({ courseId, unitId }: { courseId: string; unitId: string | null }) {
  const user = await requireTeacher();
  const classes = await getClassChoices(user.id);
  // Open classes only: archived ones can't take new practice.
  if (!classes.some((c) => c.id === courseId)) notFound();
  return (
    <Card className="mt-6 p-6">
      <ReviewForm
        placement={{
          classes,
          courseId,
          unitId,
          cancelHref: classUnitsPath(courseId),
          submitLabel: "Create practice",
        }}
      />
    </Card>
  );
}
