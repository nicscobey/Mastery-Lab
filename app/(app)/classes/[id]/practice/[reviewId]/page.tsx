import { HelperItem } from "@/app/ui/helper-item";
import { WhoProvider } from "@/app/ui/who";
import { getWho } from "@/lib/who-data";
import type { Metadata } from "next";
import Link from "next/link";
import { OnlyTestStudent } from "@/app/ui/only-test-student";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SaveChanges } from "@/app/ui/save-changes";
import { ActionButton } from "@/app/ui/action-button";
import { MoreMenu } from "@/app/ui/assessment-after";
import { ClassSkeleton } from "@/app/ui/class-header";
import { PracticePeriodsTab } from "@/app/ui/practice-periods";
import { PracticeSettingsTab } from "@/app/ui/practice-settings";
import { PracticeShell } from "@/app/ui/practice-shell";
import { PracticeSkills, type SkillChoice } from "@/app/ui/practice-skills";
import { PracticeUnitMenu } from "@/app/ui/practice-unit";
import { ReviewClasses } from "@/app/ui/review-classes";
import { isUuid } from "@/lib/classes";
import { questionPlace } from "@/lib/question-back";
import { requireClassTeacher } from "@/lib/class-access";
import { seenBy, whenOpen } from "@/lib/open-work";
import { getOpenWork } from "@/lib/open-work-data";
import { getItemSemester } from "@/lib/semester-data";
import { getCanvasDue } from "@/lib/canvas-due";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, practicePath, practicePeriodPath, practicePreviewPath } from "@/lib/paths";
import { practiceSettingsSummary, parsePracticeTab, practiceStatusTag, skillBlockers, skillsStatus, type PracticeTab } from "@/lib/practice-page";
import { getPracticePage } from "@/lib/practice-page-data";
import type { TabStatus } from "@/lib/assessment-page";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { reviewAction } from "@/lib/review-actions";
import { getReviewClasses, sortClassRows, toPlanClass } from "@/lib/review-classes";
import { practiceClassOf } from "@/lib/reviews";
import { getCompletedTutorials } from "@/lib/tutorials";

export const metadata: Metadata = {
  title: "Practice",
};

// A practice in its class (docs/one-page-builder-design.md §12): one page
// with Skills · Settings · Periods & dates (Periods & progress first once
// assigned). "New practice" opens it with ?new=1 (the name selected); ?tab=
// keeps the open tab.
export default function PracticePage({ params, searchParams }: PageProps<"/classes/[id]/practice/[reviewId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, reviewId }, query]) => (
          <Practice courseId={id} reviewId={reviewId} tab={query.tab} isNew={query.new === "1"} added={isUuid(String(query.added)) ? String(query.added) : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Practice({ courseId, reviewId, tab: tabParam, isNew, added }: { courseId: string; reviewId: string; tab: unknown; isNew: boolean; added: string | null }) {
  const { teacherId, access } = await requireClassTeacher(courseId, "see");
  const [content, tutorials] = await Promise.all([getClassContent(teacherId, courseId), getCompletedTutorials()]);
  if (!content) notFound();
  if (!access.canEdit) {
    const placed = content.activities.find((a) => a.reviewId === reviewId);
    if (!placed) notFound();
    return (
      <HelperItem
        content={content}
        item={{ ...placed, kind: "practice" }}
        previewHref={placed.skillIds.length > 0 ? practicePreviewPath(courseId, reviewId) : null}
        results={(period) => practicePeriodPath(courseId, reviewId, period)}
      />
    );
  }
  const [page, canvasDue] = await Promise.all([getPracticePage(teacherId, content, reviewId), getCanvasDue(content.course.id, "practice", reviewId)]);
  if (!page) {
    // A link with the wrong class (copied by hand, say) goes to the right one.
    const home = await practiceClassOf(reviewId);
    if (home && home !== courseId) redirect(practicePath(home, reviewId));
    notFound();
  }
  const { review, settings } = page;
  const now = new Date().getTime();
  const unit = content.units.find((u) => u.id === review.unitId) ?? null;
  const assignedCount = review.assignments.length;
  const semester = await getItemSemester(settings.activityId);
  const tab = parsePracticeTab(tabParam, assignedCount > 0);
  const act = (op: Parameters<typeof reviewAction>[0]) => reviewAction.bind(null, op, review.id);

  // Skills: the class's own and shared ones, with where they sit.
  const skillFacts = new Map(content.skills.map((s) => [s.id, s]));
  const toChoice = (o: { id: string; code: string | null; title: string; activeQuestions: number; archived: boolean }): SkillChoice => ({
    id: o.id,
    code: o.code,
    title: o.title,
    activeQuestions: o.activeQuestions,
    archived: o.archived,
    unitId: skillFacts.get(o.id)?.unitId ?? null,
  });
  const selected = review.objectives.map(toChoice);
  // Back from writing a question for one of its skills.
  const addedTo = added ? await questionPlace(added) : null;
  const blockers = skillBlockers(selected);
  const categoryName = page.categories.find((c) => c.id === settings.categoryId)?.name ?? null;
  const statuses: Record<PracticeTab, TabStatus> = {
    skills: skillsStatus(selected),
    settings: { tone: "done", text: practiceSettingsSummary(categoryName, page.categories.length > 0, settings.calculator) },
    periods: assignedCount === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: practiceStatusTag(assignedCount) },
  };

  const taken = new Set(page.rows.map((r) => r.periodId));
  const unassigned = page.periods
    .filter((p) => !p.archived && !taken.has(p.id))
    .map((p) => ({ id: p.id, label: p.label, linked: p.linked, timeZone: p.timeZone }));
  const rows = [...page.rows].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const classRows = assignedCount > 0 ? sortClassRows(await getReviewClasses(review.assignments, review)) : [];
  const whenItOpens = whenOpen(rows, now);
  const [work, whoData] = await Promise.all([getOpenWork("practice", review.id), getWho(courseId, "practice", review.id, rows.map((r) => r.id))]);
  const firstLive = rows.find((r) => !r.archived);

  const duplicate = <ActionButton action={act("duplicate")} label="Duplicate" pendingLabel="Duplicating…" />;
  const archive = (
    <ActionButton
      action={act("archive")}
      label="Archive"
      pendingLabel="Archiving…"
      confirmMessage={
        assignedCount > 0
          ? "Archive this practice? It can't be assigned to more periods while archived. Periods that already have it keep working."
          : "Archive this practice? You can unarchive it later."
      }
    />
  );
  const more = review.archived ? (
    <ActionButton action={act("unarchive")} label="Unarchive" pendingLabel="Unarchiving…" />
  ) : (
    <MoreMenu>
      {duplicate}
      {archive}
    </MoreMenu>
  );

  return (
    <SaveChanges
      courseId={courseId}
      kind="practice"
      itemId={review.id}
      open={!review.archived && whenItOpens.open}
      opensAt={review.archived ? null : whenItOpens.opensAt}
      who={seenBy(rows.filter((r) => !r.archived && Date.parse(r.opensAt) <= now).map((r) => r.label))}
      work={work}
    >
      <PracticeShell
        courseId={courseId}
        reviewId={review.id}
        breadcrumb={
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
            <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
              {content.course.name}
            </Link>
            <span aria-hidden>/</span>
            <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
              {unit?.title ?? "No unit"}
            </Link>
            {review.activityId && !review.archived && (
              <PracticeUnitMenu
                courseId={courseId}
                activityId={review.activityId}
                unitId={review.unitId}
                units={content.units.map((u) => ({ id: u.id, title: u.title }))}
              />
            )}
            <span aria-hidden>/</span>
            <span className="text-slate-900">Practice</span>
          </nav>
        }
        title={settings.title}
        assigned={assignedCount}
        archived={review.archived}
        notice={!review.archived && classRows.some((r) => r.hasAttempts) ? await OnlyTestStudent({ kind: "practice", itemId: review.id, periods: content.periods }) : null}
        previewHref={selected.length > 0 ? practicePreviewPath(courseId, review.id) : null}
        progressHref={firstLive && rows.filter((r) => !r.archived).length === 1 ? practicePeriodPath(courseId, review.id, firstLive.periodId) : null}
        categoryId={settings.categoryId}
        initialTab={tab}
        isNew={isNew}
        showTip={!tutorials.has("autosave_tip")}
        statuses={statuses}
        more={more}
        panels={{
          skills: (
            <PracticeSkills
              courseId={courseId}
              reviewId={review.id}
              unitId={review.unitId}
              units={content.units.map((u) => ({ id: u.id, title: u.title }))}
              selected={selected}
              skills={[...selected, ...review.available.map(toChoice)]}
              assigned={assignedCount}
              editable={!review.archived}
              added={addedTo}
            />
          ),
          settings: (
            <PracticeSettingsTab
              courseId={courseId}
              reviewId={review.id}
              initial={settings}
              semester={semester}
              defaults={page.defaults}
              categories={page.categories}
              sheets={SHEETS.map((s) => ({ id: s.id, title: s.title }))}
              assigned={assignedCount}
              archived={review.archived}
            />
          ),
          periods: (
            <WhoProvider kind="practice" title={settings.title} data={whoData}>
              <PracticePeriodsTab
                key={rows.map((r) => r.id).join()}
                courseId={courseId}
                reviewId={review.id}
                now={now}
                hasCategories={page.categories.length > 0}
                blockers={blockers}
                unassigned={unassigned}
                assigned={rows}
                schoolDays={page.schoolDays}
                hasCalendar={page.periods.some((p) => p.linked)}
                defaultAfterLock={page.defaults.afterLock}
                canvasDue={canvasDue}
                archived={review.archived}
                datesEditor={classRows.length > 0 ? <ReviewClasses courseId={courseId} reviewId={review.id} rows={classRows} plan={classRows.map(toPlanClass)} /> : null}
              />
            </WhoProvider>
          ),
        }}
      />
    </SaveChanges>
  );
}
