import { getPapersToCheckIn, getSubmitWays } from "@/lib/submit-ways-data";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { CopiedNote } from "@/app/ui/class-start";
import { ClosedUnits } from "@/app/ui/closed-units";
import { ToastProvider } from "@/app/ui/toast";
import { UndescribedPictures } from "@/app/ui/undescribed-pictures";
import { UnitsBoard } from "@/app/ui/units-board";
import { UnitsList } from "@/app/ui/units-list";
import { requireClassTeacher } from "@/lib/class-access";
import { getLabPickerCategories } from "@/lib/class-grade-data";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getCanvasDues } from "@/lib/canvas-due";
import { boardSections } from "@/lib/board-sections";
import { copyKey, showCopied } from "@/lib/class-copy";
import { getCopyChoices } from "@/lib/class-copy-data";
import { getClassContent } from "@/lib/class-content";
import { getHomeDismissals } from "@/lib/home-dismissals";
import { classBones } from "@/lib/labs/dissection/class-list";
import { sizeOf, sizeSays } from "@/lib/labs/dissection/choose-bones";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { LABS } from "@/lib/labs/registry";
import { KIND_GROUPS, type KindGroup } from "@/lib/materials";
import { classMaterialsPath } from "@/lib/paths";
import { unitView, type UnitView } from "@/lib/unit-weeks";
import { LESSONS } from "@/lib/lessons/catalog";

export const metadata: Metadata = {
  title: "Units",
};

// A class's Units tab (docs/navigation-redesign-tech.md §3.2): only what's in a
// unit. The old ?show=practice and so on are now that kind in Materials.
export default function UnitsPage({ params, searchParams }: PageProps<"/classes/[id]/units">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Units courseId={id} kind={KIND_GROUPS.find((g) => g.id === query.show)?.id ?? null} view={unitView(query.view)} />
        ))}
      </Suspense>
    </main>
  );
}

async function Units({ courseId, kind, view }: { courseId: string; kind: KindGroup | null; view: UnitView }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "see");
  if (kind && access.canEdit) redirect(classMaterialsPath(courseId, { kind }));
  // Read alongside the class. If it isn't the teacher's class this can fail,
  // and "not found" should win, so the failure only counts when awaited.
  const categories = getLabPickerCategories(courseId);
  categories.catch(() => {});
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  if (content.course.closedAt) {
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="units" />
        <ClosedUnits course={content.course} sections={boardSections(content, new Date(), {}, new Map(), { ways: await getSubmitWays() })} canCopy={access.canChangeSettings} />
      </div>
    );
  }
  const [gradeCategories, toGrade, dues, { classes: sources, last }, dismissed, bones, ways, toCheckIn] = await Promise.all([
    categories,
    getWorkToGrade(),
    getCanvasDues(courseId),
    // Copying a class in is for whoever has all of it.
    access.canChangeSettings ? getCopyChoices(courseId) : { classes: [], last: null },
    getHomeDismissals(),
    access.canEdit && content.labs.some((l) => usesBoneList(l.labId) && !l.archived) ? classBones(courseId) : null,
    getSubmitWays(),
    getPapersToCheckIn(courseId),
  ]);
  if (!access.canEdit) {
    return (
      <div className="space-y-6">
        <ClassHeader content={content} tab="units" />
        <UnitsList sections={boardSections(content, new Date(), waitingBy(toGrade ?? [], "activityId"), dues, { ways, toCheckIn })} />
      </div>
    );
  }
  const justCopied = last && showCopied(last, new Date()) && !dismissed.some((d) => d.kind === "newclass" && d.key === copyKey(last.id)) ? last : null;
  return (
    <div className="space-y-6">
      <ClassHeader content={content} tab="units" />
      {justCopied && <CopiedNote courseId={courseId} copy={justCopied} inWeeks={view === "week"} />}
      <UndescribedPictures courseId={courseId} skills={content.skills} />
      <ToastProvider>
        <UnitsBoard
          sections={boardSections(content, new Date(), waitingBy(toGrade ?? [], "activityId"), dues, { ways, toCheckIn })}
          initialView={view}
          boneList={bones && { list: bones.list, size: sizeSays(sizeOf(bones.list)), canChange: access.canChangeSettings }}
          setup={{
            courseId,
            units: content.units.map((u) => ({ id: u.id, title: u.title, current: u.id === content.course.currentUnitId })),
            catalog: [...LABS, ...LESSONS],
            subject: content.course.subject,
            periods: content.periods.filter((p) => !p.archived).map((p) => ({ id: p.id, label: p.label })),
            gradeCategories,
            canCopy: sources.length > 0,
            tab: "units",
          }}
        />
      </ToastProvider>
    </div>
  );
}
