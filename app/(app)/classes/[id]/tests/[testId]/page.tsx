import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { TestQuestions, TestSettingsForm } from "@/app/ui/test-builder";
import { TestAssignForm, TestPeriodEditForm } from "@/app/ui/test-period-forms";
import { getCourseDefaults } from "@/lib/gradebook-data";
import { isSheetId } from "@/lib/reference-sheets/registry";
import { AttemptCountsForm } from "@/app/ui/test-student-controls";
import { KindTag } from "@/app/ui/units-board";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, testLivePath, testPreviewPath, testResultsPath } from "@/lib/paths";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { closeTestPeriodNow, publishTest, releaseTestResults, removeTest, setTestArchived, setTestPeriodArchived, unpublishTest } from "@/lib/test-actions";
import { periodIsLive } from "@/lib/test-live";
import {
  canCloseNow,
  closeNowConfirmText,
  kindLabel,
  periodCountsText,
  pointsLabel,
  questionCount,
  questionsLabel,
  releaseConfirmText,
  releaseLabel,
  totalPoints,
} from "@/lib/test-rules";
import { getTestBuilder, type TestPeriod } from "@/lib/tests";

export const metadata: Metadata = {
  title: "Test",
};

// A test in its class (docs/redesign-phase-8-plan.md, 8a): settings, its
// questions and Add questions, the periods it's assigned to, and Publish.
export default function TestPage({ params }: PageProps<"/classes/[id]/tests/[testId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId }) => (
          <TestBuilderPage courseId={id} testId={testId} />
        ))}
      </Suspense>
    </main>
  );
}

async function TestBuilderPage({ courseId, testId }: { courseId: string; testId: string }) {
  const user = await requireTeacher();
  const [content, defaults] = await Promise.all([getClassContent(user.id, courseId), getCourseDefaults(courseId)]);
  if (!content) notFound();
  const builder = await getTestBuilder(content, testId);
  if (!builder) notFound();
  const { test, placed, items, started } = builder;
  const unit = content.units.find((u) => u.id === placed.unitId);
  const everAssigned = placed.assignments.length > 0;
  const now = new Date().getTime();
  const taken = new Set(builder.periods.map((p) => p.periodId));
  const unassigned = content.periods.filter((p) => !p.archived && !taken.has(p.id)).map((p) => ({ id: p.id, label: p.label }));
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const name = kindLabel(test.kind).toLowerCase();

  return (
    <>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
        <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
          {content.course.name}
        </Link>
        <span aria-hidden>/</span>
        <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
          {unit?.title ?? "No unit"}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-slate-900">{test.title}</span>
      </nav>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <KindTag kind="test" testKind={test.kind} />
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{test.title}</h1>
            {test.archived ? (
              <StatusBadge tone="slate">Archived</StatusBadge>
            ) : test.status === "draft" ? (
              <StatusBadge tone="slate">Draft</StatusBadge>
            ) : (
              <StatusBadge tone="accent">Published</StatusBadge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {[unit?.title ?? "No unit", `${test.timeLimitMinutes} min`, questionsLabel(questionCount(items)), pointsLabel(totalPoints(items))].join(
              " · ",
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {questionCount(items) > 0 && (
            <Link href={testPreviewPath(courseId, test.id)} className={secondaryButtonClass}>
              Preview as student
            </Link>
          )}
          {!test.archived && test.status === "draft" && (
            <ActionButton action={publishTest.bind(null, courseId, test.id)} label="Publish" pendingLabel="Publishing…" tone="primary" />
          )}
          {!test.archived && test.status === "published" && !everAssigned && (
            <ActionButton action={unpublishTest.bind(null, courseId, test.id)} label="Back to draft" pendingLabel="Saving…" />
          )}
          {test.archived ? null : everAssigned ? (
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
          )}
        </div>
      </div>

      {test.archived && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This {name} is archived. Students don&rsquo;t see it; their work stays in Grades.</span>
          <ActionButton
            action={setTestArchived.bind(null, courseId, test.id, false)}
            label="Unarchive"
            pendingLabel="Unarchiving…"
            tone="primary"
          />
        </div>
      )}

      <div className="mt-8 space-y-6">
        <Card title="Periods" description="Each period has its own dates and settings.">
          {builder.periods.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">
              {test.status === "draft" ? `Not assigned yet. Publish the ${name} to assign it to periods.` : "Not assigned yet."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="test-periods">
              {builder.periods
                .slice()
                .sort((x, y) => (labelFor.get(x.periodId) ?? "").localeCompare(labelFor.get(y.periodId) ?? "", undefined, { numeric: true }))
                .map((p) => (
                  <PeriodRow key={p.id} courseId={courseId} testId={test.id} kindWord={name} period={p} label={labelFor.get(p.periodId) ?? "A period"} testArchived={test.archived} now={now} />
                ))}
            </ul>
          )}
          {builder.periods.length > 0 && !test.archived && (
            <div className="border-t border-slate-100 px-5 py-4">
              <TestAlertsSetup variant="assigned" />
            </div>
          )}
          {!test.archived && test.status === "published" && unassigned.length > 0 && (
            <details className="border-t border-slate-100 px-5 py-4" open={builder.periods.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold text-brand-700">
                Assign to {builder.periods.length === 0 ? "periods" : "more periods"}
              </summary>
              <div className="mt-4">
                <TestAssignForm
                  courseId={courseId}
                  testId={test.id}
                  periods={unassigned}
                  defaults={
                    defaults
                      ? {
                          sheets: defaults.assessment.reference_sheet_ids.filter(isSheetId),
                          release: defaults.assessment.results_release,
                          showAnswers: defaults.assessment.show_answers,
                        }
                      : undefined
                  }
                />
              </div>
            </details>
          )}
        </Card>

        <Card title="Settings">
          <div className="px-5 py-4">
            <TestSettingsForm courseId={courseId} test={test} locked={started} />
          </div>
          <div className="border-t border-slate-100 px-5 py-4">
            <AttemptCountsForm courseId={courseId} testId={test.id} value={test.attemptCounts} />
            <p className="mt-2 text-xs text-slate-500">
              Only matters when you give a student another attempt (on a period&rsquo;s results). Changing it updates every period.
            </p>
          </div>
        </Card>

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
      </div>
    </>
  );
}

function PeriodRow({
  courseId,
  testId,
  kindWord,
  period: p,
  label,
  testArchived,
  now,
}: {
  courseId: string;
  testId: string;
  kindWord: string;
  period: TestPeriod;
  label: string;
  testArchived: boolean;
  now: number;
}) {
  const opened = Date.parse(p.opensAt) <= now;
  const started = p.counts.inProgress + p.counts.submitted > 0;
  const sheets = SHEETS.filter((s) => p.sheets.includes(s.id)).map((s) => s.title);
  const canRelease = !p.archived && !p.releasedAt && p.release !== "on_submit";
  return (
    <li className="space-y-2 px-5 py-4 text-sm" data-testid="test-period-row" data-period-test-id={p.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-slate-900">{label}</span>
        {p.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
        {!p.graded && <StatusBadge tone="slate">Not graded</StatusBadge>}
        <span className="text-slate-600">
          {opened ? "Opened" : "Opens"} <LocalTime value={p.opensAt} /> ·{" "}
          {p.closesAt === null ? (
            <span data-testid="test-period-no-close">open until you close it</span>
          ) : (
            <>
              {Date.parse(p.closesAt) <= now ? "closed" : "closes"} <LocalTime value={p.closesAt} />
            </>
          )}
        </span>
      </div>
      <p className="text-slate-600" data-testid="test-period-counts">
        {periodCountsText(p.counts)}
      </p>
      <p className="text-xs text-slate-500">
        {[
          `Results: ${releaseLabel(p.release).toLowerCase()}${p.releasedAt ? " (released)" : ""}`,
          p.showAnswers ? "answers shown" : "answers not shown",
          sheets.length ? `sheets: ${sheets.join(", ")}` : "no reference sheets",
        ].join(" · ")}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {!p.archived && periodIsLive(p.opensAt, p.closesAt, p.counts.inProgress, now) && (
          <Link
            href={testLivePath(courseId, testId, p.periodId)}
            className="rounded-md bg-red-50 px-2 py-1 font-medium text-red-800 hover:bg-red-100"
            data-testid="open-live-view"
          >
            Open live view
          </Link>
        )}
        {(started || p.counts.missing > 0) && (
          <Link
            href={testResultsPath(courseId, testId, p.periodId)}
            className="rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-50"
          >
            Results
          </Link>
        )}
        {!testArchived && canCloseNow(p.opensAt, p.closesAt, p.archived, now) && (
          <ActionButton
            action={closeTestPeriodNow.bind(null, courseId, p.id)}
            label="Close now"
            pendingLabel="Closing…"
            confirmMessage={closeNowConfirmText(label, kindWord, p.counts.inProgress)}
          />
        )}
        {canRelease && (
          <ActionButton
            action={releaseTestResults.bind(null, courseId, p.id)}
            label="Release results"
            pendingLabel="Releasing…"
            tone="primary"
            confirmMessage={releaseConfirmText(label, kindWord, p.showAnswers && p.release === "manual", p.stillTaking)}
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
              confirmMessage={`Archive this test in ${label}? Students there stop seeing it; their work stays in Grades.`}
            />
          ))}
      </div>
      {!p.archived && !testArchived && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand-700">Edit dates and settings</summary>
          <div className="mt-3">
            <TestPeriodEditForm courseId={courseId} period={p} opened={opened} started={started} />
          </div>
        </details>
      )}
    </li>
  );
}
