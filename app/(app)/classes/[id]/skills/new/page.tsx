import { WayBack } from "@/app/ui/way";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassChoices } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "New skill",
};

// New skill in this class; ?unit=<id> (from + New in a unit) puts it there.
export default function NewSkillPage({ params, searchParams }: PageProps<"/classes/[id]/skills/new">) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <Suspense fallback={<div className="way-back" />}>
          {params.then(({ id }) => (
            <WayBack href={classUnitsPath(id)} label="Units" />
          ))}
        </Suspense>
        <h1 className="page-title">New skill</h1>
        <p className="mt-2 text-slate-600">
          Something students should become proficient in. Proficiency is tracked separately for each skill.
        </p>
      </PageTop>
      <Suspense fallback={<div className="mt-6 h-80 panel" />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <TeacherForm courseId={id} unitId={typeof query.unit === "string" ? query.unit : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function TeacherForm({ courseId, unitId }: { courseId: string; unitId: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const classes = await getClassChoices(teacherId);
  // Open classes only: archived ones can't take new skills.
  if (!classes.some((c) => c.id === courseId)) notFound();
  return (
    <Card className="mt-6 p-6">
      <ObjectiveForm
        placement={{
          classes,
          courseId,
          unitId,
          cancelHref: classUnitsPath(courseId),
          submitLabel: "Create skill",
        }}
      />
    </Card>
  );
}
