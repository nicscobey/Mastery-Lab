import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { NeedsClass } from "@/app/ui/needs-class";
import { ReviewForm } from "@/app/ui/review-form";
import { requireTeacher } from "@/lib/auth";
import { getClassChoices } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "New practice",
};

const param = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

// ?class=<id>&unit=<id> come from + New on a class's Units tab. Without them
// the teacher chooses the class (docs/navigation-redesign-tech.md, phase 2).
export default function NewReviewPage({ searchParams }: PageProps<"/reviews/new">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New practice</h1>
      <p className="mt-2 text-slate-600">Next you&rsquo;ll choose its skills.</p>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {searchParams.then((query) => (
          <TeacherForm courseId={param(query.class)} unitId={param(query.unit)} />
        ))}
      </Suspense>
    </main>
  );
}

// Students are sent back to the dashboard; create_review also checks the role.
async function TeacherForm({ courseId, unitId }: { courseId: string | null; unitId: string | null }) {
  const user = await requireTeacher();
  const classes = await getClassChoices(user.id);
  if (classes.length === 0) return <NeedsClass />;
  const fromClass = classes.some((c) => c.id === courseId);
  return (
    <Card className="mt-6 p-6">
      <ReviewForm
        placement={{
          classes,
          courseId,
          unitId,
          cancelHref: fromClass && courseId ? classUnitsPath(courseId) : "/reviews",
          submitLabel: "Create practice",
        }}
      />
    </Card>
  );
}
