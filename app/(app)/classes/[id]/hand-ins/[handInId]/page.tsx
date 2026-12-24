import { Card } from "@/app/ui/card";
import { HelperItem } from "@/app/ui/helper-item";
import { WhoProvider } from "@/app/ui/who";
import { getWho } from "@/lib/who-data";
import type { Metadata } from "next";
import Link from "next/link";
import { OnlyTestStudent } from "@/app/ui/only-test-student";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SaveChanges } from "@/app/ui/save-changes";
import { ActionButton } from "@/app/ui/action-button";
import { UnassignButton } from "@/app/ui/assign-button";
import { ToastProvider } from "@/app/ui/toast";
import { MoreMenu } from "@/app/ui/assessment-after";
import { HandInBuilder, ResultsPanel } from "@/app/ui/hand-in/hand-in-builder";
import { VideoBuilderSkeleton } from "@/app/ui/video/video-builder-skeleton";
import { requireClassTeacher } from "@/lib/class-access";
import { seenBy, whenOpen } from "@/lib/open-work";
import { getOpenWork } from "@/lib/open-work-data";
import { getItemGrading } from "@/lib/class-grade-data";
import { getItemSemester } from "@/lib/semester-data";
import { getCanvasDue } from "@/lib/canvas-due";
import { getClassContent } from "@/lib/class-content";
import { removeHandIn, setHandInArchived, setHandInPeriodArchived } from "@/lib/hand-in-actions";
import { getHandInPage } from "@/lib/hand-in-data";
import { parseHandInTab } from "@/lib/hand-in/settings";
import { classPath, graderPath, classUnitsPath } from "@/lib/paths";
import { getCompletedTutorials } from "@/lib/tutorials";

export const metadata: Metadata = {
  title: "Hand-in",
};

// A hand-in in its class (docs/hand-in-grader-calendar-design.md, Part 1):
// one page with Instructions · Settings · Periods & dates · Results.
// "+ Add → Hand-in" lands here with ?new=1 (the name selected); ?tab= keeps the tab.
export default function HandInPage({ params, searchParams }: PageProps<"/classes/[id]/hand-ins/[handInId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<VideoBuilderSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, handInId }, query]) => (
          <HandIn courseId={id} handInId={handInId} tab={query.tab} isNew={query.new === "1"} />
        ))}
      </Suspense>
    </main>
  );
}

async function HandIn({ courseId, handInId, tab, isNew }: { courseId: string; handInId: string; tab: unknown; isNew: boolean }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "see");
  const [content, tutorials] = await Promise.all([getClassContent(teacherId, courseId), getCompletedTutorials()]);
  if (!content) notFound();
  if (!access.canEdit) {
    const placed = content.handIns.find((h) => h.handInId === handInId);
    if (!placed) notFound();
    const page = await getHandInPage(content, handInId);
    if (!page) notFound();
    return (
      <HelperItem content={content} item={{ ...placed, kind: "handin" }} grade={(period) => graderPath(courseId, handInId, period)}>
        <ToastProvider>
          <Card title="Results">
            <div className="p-5">
            <ResultsPanel courseId={courseId} activityId={page.activityId} handIn={page.handIn} periods={page.periods} students={page.students} together={page.together} />
            </div>
          </Card>
        </ToastProvider>
      </HelperItem>
    );
  }
  const [page, canvasDue] = await Promise.all([getHandInPage(content, handInId), getCanvasDue(courseId, "hand_in", handInId)]);
  if (!page) notFound();
  const { handIn, periods, students, started } = page;
  const grading = await getItemGrading(courseId, page.activityId);
  const semester = await getItemSemester(page.activityId);
  const now = new Date().getTime();
  const whenItOpens = whenOpen(periods, now);
  const [work, whoData] = await Promise.all([getOpenWork("handin", handIn.id), getWho(courseId, "handin", handIn.id, periods.map((p) => p.id))]);
  const unit = content.units.find((u) => u.id === page.unitId);
  const taken = new Set(periods.map((p) => p.periodId));
  const unassigned = content.periods.filter((p) => !p.archived && !taken.has(p.id)).map((p) => ({ id: p.id, label: p.label }));

  const more = handIn.archived ? (
    <ActionButton action={setHandInArchived.bind(null, courseId, handIn.id, false)} label="Unarchive" pendingLabel="Unarchiving…" />
  ) : (
    <MoreMenu>
      {started ? (
        <ActionButton
          action={setHandInArchived.bind(null, courseId, handIn.id, true)}
          label="Archive"
          pendingLabel="Archiving…"
          confirmMessage={`Archive ${handIn.title}? Students stop seeing it; what they handed in stays.`}
        />
      ) : (
        <ActionButton
          action={removeHandIn.bind(null, courseId, handIn.id)}
          label="Remove from class"
          pendingLabel="Removing…"
          tone="danger"
          confirmMessage={`Remove ${handIn.title} from this class? Nobody has added a page yet, so nothing is lost.`}
        />
      )}
    </MoreMenu>
  );
  const rowActions = Object.fromEntries(
    periods.map((p) => [
      p.id,
      p.archived ? (
        <ActionButton key={p.id} action={setHandInPeriodArchived.bind(null, courseId, p.id, false)} label="Restore" pendingLabel="Restoring…" />
      ) : (
        <span key={p.id} className="inline-flex flex-wrap justify-end gap-1">
          {!students.some((s) => s.assignmentId === p.id && s.version !== null) && <UnassignButton courseId={courseId} kind="handin" assignmentId={p.id} label={p.label} />}
          <ActionButton
            action={setHandInPeriodArchived.bind(null, courseId, p.id, true)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmMessage={`Archive ${handIn.title} in ${p.label}? Students there stop seeing it; what they handed in stays.`}
          />
        </span>
      ),
    ]),
  );

  // Around the builder, which starts over when its periods change: "Assigned · Undo" stays.
  return (
    <ToastProvider>
      <SaveChanges
        courseId={courseId}
        kind="handin"
        itemId={handIn.id}
        open={!handIn.archived && whenItOpens.open}
        opensAt={handIn.archived ? null : whenItOpens.opensAt}
        who={seenBy(periods.filter((r) => !r.archived && Date.parse(r.opensAt) <= now).map((r) => r.label))}
        work={work}
      >
        <WhoProvider kind="handin" title={handIn.title} data={whoData}>
          <HandInBuilder
            key={periods.map((p) => `${p.id}:${p.archived}`).join()}
            courseId={courseId}
            breadcrumb={
              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
                  {content.course.name}
                </Link>
                <span aria-hidden>/</span>
                <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
                  {unit?.title ?? "No unit"}
                </Link>
                <span aria-hidden>/</span>
                <span className="text-slate-900">Hand-in</span>
              </nav>
            }
            handIn={handIn}
            notice={started && !handIn.archived ? await OnlyTestStudent({ kind: "handin", itemId: handIn.id, periods: content.periods }) : null}
            periods={periods}
            unassigned={unassigned}
            canvasDue={canvasDue}
            students={students}
            together={page.together}
            activityId={page.activityId}
            semester={semester}
            categories={grading.categories}
            categoryId={grading.categoryId}
            initialTab={parseHandInTab(tab, periods.length > 0)}
            isNew={isNew}
            showTip={!tutorials.has("autosave_tip")}
            more={more}
            rowActions={rowActions}
          />
        </WhoProvider>
      </SaveChanges>
    </ToastProvider>
  );
}
