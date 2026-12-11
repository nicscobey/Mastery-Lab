import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { AssessmentPeriodsTab, type AssignedRowView } from "@/app/ui/assessment-periods";
import { AssessmentSettingsTab } from "@/app/ui/assessment-settings";
import { AssessmentShell } from "@/app/ui/assessment-shell";
import { ClassSkeleton } from "@/app/ui/class-header";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { TestQuestions } from "@/app/ui/test-builder";
import { getAssessmentPage, type AssignedRow } from "@/lib/assessment-data";
import { assignBlocker, parseTab, settingsSummary, statusTag, type AssessmentTab, type TabStatus } from "@/lib/assessment-page";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, testLivePath, testPreviewPath, testResultsPath } from "@/lib/paths";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { closeTestPeriodNow, releaseTestResults, removeTest, setTestArchived, setTestPeriodArchived } from "@/lib/test-actions";
import { periodIsLive } from "@/lib/test-live";
import {
  canCloseNow,
  closeNowConfirmText,
  periodCountsText,
  pointsLabel,
  questionCount,
  questionsLabel,
  releaseConfirmText,
  totalPoints,
} from "@/lib/test-rules";
import { getCompletedTutorials } from "@/lib/tutorials";

export const metadata: Metadata = {
  title: "Assessment",
};

// An assessment in its class (docs/one-page-builder-design.md §3–§5): one page
// with Questions · Settings · Periods & dates. "+ Add to unit" opens it with
// ?new=1 (the name selected); ?tab= keeps the open tab.
export default function AssessmentPage({ params, searchParams }: PageProps<"/classes/[id]/tests/[testId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, testId }, query]) => (
          <AssessmentBuilder courseId={id} testId={testId} tab={query.tab} isNew={query.new === "1"} />
        ))}
      </Suspense>
    </main>
  );
}

async function AssessmentBuilder({ courseId, testId, tab: tabParam, isNew }: { courseId: string; testId: string; tab: unknown; isNew: boolean }) {
  const user = await requireTeacher();
  const [content, tutorials] = await Promise.all([getClassContent(user.id, courseId), getCompletedTutorials()]);
  if (!content) notFound();
  const page = await getAssessmentPage(content, testId);
  if (!page) notFound();
  const { builder, settings } = page;
  const { test, placed, items } = builder;
  const now = new Date().getTime();
  const unit = content.units.find((u) => u.id === placed.unitId);
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const started = builder.started;
  const byLabel = (x: { periodId: string }, y: { periodId: string }) =>
    (labelFor.get(x.periodId) ?? "").localeCompare(labelFor.get(y.periodId) ?? "", undefined, { numeric: true });

  // Questions tab: what it has, and what stops assigning.
  const picked = new Set(items.flatMap((i) => (i.kind === "question" ? [i.questionId] : [])));
  const heldHere = new Set(builder.heldHere);
  const pools = new Map(
    builder.skills.map((s) => [s.id, s.questions.filter((q) => !picked.has(q.id) && (!q.held || heldHere.has(q.id))).length]),
  );
  const drafts = new Set(builder.questions.filter((q) => q.status === "draft").map((q) => q.id));
  const blocker = assignBlocker(items, pools, drafts);
  const n = questionCount(items);

  const categoryName = page.categories.find((c) => c.id === settings.categoryId)?.name ?? null;
  const assignedCount = builder.periods.length;
  const tab = parseTab(tabParam, assignedCount > 0);
  const statuses: Record<AssessmentTab, TabStatus> = {
    questions: blocker
      ? { tone: n === 0 ? "todo" : "warn", text: n === 0 ? "No questions yet" : blocker }
      : { tone: "done", text: `${questionsLabel(n)} · ${pointsLabel(totalPoints(items))}` },
    settings: { tone: "done", text: settingsSummary(settings.timeLimitMinutes, categoryName, page.categories.length > 0) },
    periods: assignedCount === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: statusTag(assignedCount) },
  };

  const taken = new Set(builder.periods.map((p) => p.periodId));
  const unassigned = page.periods
    .filter((p) => !p.archived && !taken.has(p.id))
    .map((p) => ({ id: p.id, label: p.label, linked: p.linked, timeZone: p.timeZone }));
  const linkedFor = new Map(page.periods.map((p) => [p.id, p.linked]));
  const item = { sheets: settings.sheets, calculator: settings.calculator, release: settings.release, showAnswers: settings.showAnswers };
  const sheets = SHEETS.map((s) => ({ id: s.id, title: s.title }));
  const rows = [...page.rows].sort(byLabel);

  const assigned: AssignedRowView[] = rows.map((r) => ({
    id: r.id,
    periodId: r.periodId,
    label: labelFor.get(r.periodId) ?? "A period",
    opensAt: r.opensAt,
    dueAt: r.dueAt,
    locksAt: r.locksAt,
    afterLock: r.afterLock,
    dueDay: r.dueDay,
    rule: r.rule,
    settings: { sheets: r.sheets, calculator: r.calculator, release: r.release, showAnswers: r.showAnswers },
    opened: Date.parse(r.opensAt) <= now,
    archived: r.archived,
    linked: linkedFor.get(r.periodId) ?? false,
    countsText: periodCountsText(r.counts),
    released: r.releasedAt !== null,
    closed: r.closesAt !== null && Date.parse(r.closesAt) <= now,
    actions: <RowActions courseId={courseId} testId={test.id} row={r} label={labelFor.get(r.periodId) ?? "A period"} testArchived={test.archived} now={now} />,
  }));

  const more = test.archived ? (
    <ActionButton action={setTestArchived.bind(null, courseId, test.id, false)} label="Unarchive" pendingLabel="Unarchiving…" />
  ) : assignedCount > 0 ? (
    <ActionButton
      action={setTestArchived.bind(null, courseId, test.id, true)}
      label="Archive"
      pendingLabel="Archiving…"
      confirmMessage={`Archive ${test.title}? Students stop seeing it; their work stays in Grades.`}
    />
  ) : (
    <ActionButton
      action={removeTest.bind(null, courseId, test.id)}
      label="Remove from class"
      pendingLabel="Removing…"
      tone="danger"
      confirmMessage={`Remove ${test.title} from this class? It was never assigned, so nothing is lost. Questions saved to a skill stay in that skill.`}
    />
  );

  return (
    <AssessmentShell
      courseId={courseId}
      testId={test.id}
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
          <span className="text-slate-900">Assessment</span>
        </nav>
      }
      title={settings.title}
      assigned={assignedCount}
      archived={test.archived}
      locked={started}
      previewHref={n > 0 ? testPreviewPath(courseId, test.id) : null}
      initialTab={tab}
      isNew={isNew}
      showTip={!tutorials.has("autosave_tip")}
      statuses={statuses}
      more={more}
      panels={{
        questions: (
          <TestQuestions
            courseId={courseId}
            testId={test.id}
            ownSkillId={test.ownSkillId}
            items={items}
            questions={builder.questions}
            skills={builder.skills}
            units={content.units.map((u) => ({ id: u.id, title: u.title }))}
            heldHere={builder.heldHere}
            locked={started || test.archived}
          />
        ),
        settings: (
          <AssessmentSettingsTab
            key={page.version}
            courseId={courseId}
            testId={test.id}
            initial={settings}
            defaults={page.defaults}
            categories={page.categories}
            sheets={sheets}
            unopened={rows
              .filter((r) => !r.archived && Date.parse(r.opensAt) > now)
              .map((r) => ({
                id: r.id,
                label: labelFor.get(r.periodId) ?? "A period",
                sheets: r.sheets,
                calculator: r.calculator,
                release: r.release,
                showAnswers: r.showAnswers,
              }))}
            started={started}
            archived={test.archived}
          />
        ),
        periods: (
          <>
            <AssessmentPeriodsTab
              key={rows.map((r) => r.id).join()}
              courseId={courseId}
              testId={test.id}
              now={now}
              timeLimit={settings.timeLimitMinutes}
              item={item}
              sheets={sheets}
              blockers={blocker ? [{ text: blocker, tab: "questions", button: "Go to Questions" }] : []}
              unassigned={unassigned}
              assigned={assigned}
              schoolDays={page.schoolDays}
              hasCalendar={page.periods.some((p) => p.linked)}
              archived={test.archived}
            />
            {assignedCount > 0 && !test.archived && (
              <div className="mt-4">
                <TestAlertsSetup variant="assigned" />
              </div>
            )}
          </>
        ),
      }}
    />
  );
}

/** A period's next steps: Live view, Results, Close now, Release results, Archive. */
function RowActions({
  courseId,
  testId,
  row: p,
  label,
  testArchived,
  now,
}: {
  courseId: string;
  testId: string;
  row: AssignedRow;
  label: string;
  testArchived: boolean;
  now: number;
}) {
  const started = p.counts.inProgress + p.counts.submitted > 0;
  const canRelease = !p.archived && !p.releasedAt && p.release !== "on_submit";
  return (
    <>
      {!p.archived && periodIsLive(p.opensAt, p.closesAt, p.counts.inProgress, now) && (
        <Link href={testLivePath(courseId, testId, p.periodId)} className="rounded-md bg-red-50 px-2 py-1 font-medium text-red-800 hover:bg-red-100" data-testid="open-live-view">
          Open live view
        </Link>
      )}
      {(started || p.counts.missing > 0) && (
        <Link href={testResultsPath(courseId, testId, p.periodId)} className="rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-50">
          Results
        </Link>
      )}
      {!testArchived && canCloseNow(p.opensAt, p.closesAt, p.archived, now) && (
        <ActionButton
          action={closeTestPeriodNow.bind(null, courseId, p.id)}
          label="Close now"
          pendingLabel="Closing…"
          confirmMessage={closeNowConfirmText(label, "assessment", p.counts.inProgress)}
        />
      )}
      {canRelease && (
        <ActionButton
          action={releaseTestResults.bind(null, courseId, p.id)}
          label="Release results"
          pendingLabel="Releasing…"
          tone="primary"
          confirmMessage={releaseConfirmText(label, "assessment", p.showAnswers && p.release === "manual", p.stillTaking)}
        />
      )}
      {!testArchived &&
        (p.archived ? (
          <ActionButton action={setTestPeriodArchived.bind(null, courseId, p.id, false)} label="Unarchive" pendingLabel="Unarchiving…" />
        ) : (
          <ActionButton
            action={setTestPeriodArchived.bind(null, courseId, p.id, true)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmMessage={`Archive this assessment in ${label}? Students there stop seeing it; their work stays in Grades.`}
          />
        ))}
    </>
  );
}
