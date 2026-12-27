import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { Materials } from "@/app/ui/materials";
import { ToastProvider } from "@/app/ui/toast";
import { getCanvasDues } from "@/lib/canvas-due";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import { getCopyChoices } from "@/lib/class-copy-data";
import { getLabPickerCategories } from "@/lib/class-grade-data";
import { LABS } from "@/lib/labs/registry";
import { getMaterials } from "@/lib/materials-data";
import { LESSONS } from "@/lib/lessons/catalog";

export const metadata: Metadata = {
  title: "Materials",
};

// The Materials tab (docs/materials-design.md): everything in the class in one
// list, whether or not it's in a unit or showing to students. How it's sorted
// and filtered is in the address (lib/materials.ts).
export default function MaterialsPage({ params }: PageProps<"/classes/[id]/materials">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id }) => (
          <ClassMaterials courseId={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function ClassMaterials({ courseId }: { courseId: string }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "edit");
  // As on Units: if the class isn't found, that should win over this failing.
  const categories = getLabPickerCategories(courseId);
  categories.catch(() => {});
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  const closed = content.course.closedAt !== null;
  const [gradeCategories, dues, { classes: sources }] = await Promise.all([
    categories,
    getCanvasDues(courseId),
    access.canChangeSettings && !closed ? getCopyChoices(courseId) : { classes: [] },
  ]);
  const rows = await getMaterials(content, access, dues);
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="materials" />
      <ToastProvider>
        <Materials
          rows={rows}
          closed={closed}
          setup={{
            courseId,
            units: content.units.map((u) => ({ id: u.id, title: u.title, current: u.id === content.course.currentUnitId })),
            catalog: [...LABS, ...LESSONS],
            subject: content.course.subject,
            periods: content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label })),
            gradeCategories,
            canCopy: sources.length > 0,
            tab: "materials",
          }}
        />
      </ToastProvider>
    </div>
  );
}
