import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { NeedsClass } from "@/app/ui/needs-class";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { requireTeacher } from "@/lib/auth";
import { getClassChoices } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "New skill",
};

const param = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

// ?class=<id>&unit=<id> come from + New on a class's Units tab. Without them
// the teacher chooses the class (docs/navigation-redesign-tech.md, phase 2).
export default function NewObjectivePage({ searchParams }: PageProps<"/question-bank/new">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New skill</h1>
      <p className="mt-2 text-slate-600">
        Something students should become proficient in. Proficiency is tracked separately for each skill.
      </p>
      <Suspense fallback={<div className="mt-6 h-80 rounded-xl border border-slate-200 bg-white" />}>
        {searchParams.then((query) => (
          <TeacherForm courseId={param(query.class)} unitId={param(query.unit)} />
        ))}
      </Suspense>
    </main>
  );
}

async function TeacherForm({ courseId, unitId }: { courseId: string | null; unitId: string | null }) {
  const user = await requireTeacher();
  const classes = await getClassChoices(user.id);
  if (classes.length === 0) return <NeedsClass />;
  const fromClass = classes.some((c) => c.id === courseId);
  return (
    <Card className="mt-6 p-6">
      <ObjectiveForm
        placement={{
          classes,
          courseId,
          unitId,
          cancelHref: fromClass && courseId ? classUnitsPath(courseId) : "/question-bank",
          submitLabel: "Create skill",
        }}
      />
    </Card>
  );
}
