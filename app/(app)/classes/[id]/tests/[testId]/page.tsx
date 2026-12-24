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
import { SemesterRow } from "@/app/ui/item-grading";
import { getItemSemester } from "@/lib/semester-data";
import { MoreMenu } from "@/app/ui/assessment-after";
import { PrintDialog } from "@/app/ui/print-dialog";
import { getPrintInfo } from "@/lib/print-data";
import { AssessmentPeriodsTab, type AssignedRowView } from "@/app/ui/assessment-periods";
import { LockedQuestionsCard, PeriodsResults, type ResultsRow } from "@/app/ui/assessment-results";
import { TestAfterClose } from "@/app/ui/after-close";
import { AssessmentSettingsTab } from "@/app/ui/assessment-settings";
import { AssessmentShell } from "@/app/ui/assessment-shell";
import { ClassSkeleton } from "@/app/ui/class-header";
import { TestAlertsSetup } from "@/app/ui/test-alerts";
import { TestQuestions } from "@/app/ui/test-builder";
import { getAssessmentPage, type AssignedRow } from "@/lib/assessment-data";
import { duplicateAssessment } from "@/lib/assessment-actions";
import { drawGroups } from "@/lib/passage-draw";
import { assignBlocker, headerPrimary, parseTab, periodStage, settingsSummary, statusTag, type AssessmentTab, type TabStatus } from "@/lib/assessment-page";
import { getAttentionFlags } from "@/lib/attention";
import { requireClassTeacher } from "@/lib/class-access";
import { seenBy, whenOpen } from "@/lib/open-work";
import { getOpenWork } from "@/lib/open-work-data";
import { getCanvasDue } from "@/lib/canvas-due";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath, testGradePath, testLivePath, testPreviewPath, testResultsPath } from "@/lib/paths";
import { SHEETS } from "@/lib/reference-sheets/registry";
import { closeTestPeriodNow, releaseTestResults, removeTest, setTestArchived, setTestPeriodArchived } from "@/lib/test-actions";
import {
  kindLabel,
  canCloseNow,
  closeNowConfirmText,
  periodCountsText,
  pointsLabel,
  questionCount,
  questionsLabel,
  releaseConfirmText,
  totalPoints,
} from "@/lib/test-rules";
import { createClient } from "@/lib/supabase/server";
import { getCompletedTutorials } from "@/lib/tutorials";
import { instructionsHasContent } from "@/lib/instructions";

export const metadata: Metadata = {
  title: "Assessment",
};

// An assessment in its class (docs/one-page-builder-design.md §3–§5): one page
// with Questions · Settings · Periods & dates. "+ Add to unit" opens it with
// ?new=1 (the name selected); ?tab= keeps the open tab.
export default function AssessmentPage({ params, searchParams }: PageProps<"/classes/[id]/tests/[testId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, testId }, query]) => (
          <AssessmentBuilder courseId={id} testId={testId} tab={query.tab} isNew={query.new === "1"} />
        ))}
      </Suspense>
    </main>
  );
}

/** For a helper: the periods, with results, grading and the live view. */
async function HelperTest({ courseId, teacherId, testId }: { courseId: string; teacherId: string; testId: string }) {
  const content = await getClassContent(teacherId, courseId);
  const test = content?.tests.find((t) => t.testId === testId);
  if (!content || !test) notFound();
  return (
    <HelperItem
      content={content}
      item={{ ...test, kind: "test" }}
      previewHref={test.itemCount > 0 ? testPreviewPath(courseId, testId) : null}
      results={(period) => testResultsPath(courseId, testId, period)}
      grade={(period) => testGradePath(courseId, testId, period)}
      live={(period) => testLivePath(courseId, testId, period)}
    />
  );
}

async function AssessmentBuilder({ courseId, testId, tab: tabParam, isNew }: { courseId: string; testId: string; tab: unknown; isNew: boolean }) {
  const { user, teacherId, access } = await requireClassTeacher(courseId, "see");
  if (!access.canEdit) return <HelperTest courseId={courseId} teacherId={teacherId} testId={testId} />;
  const [content, tutorials, flags] = await Promise.all([getClassContent(teacherId, courseId), getCompletedTutorials(), getAttentionFlags(teacherId, courseId)]);
  if (!content) notFound();
  const [page, canvasDue] = await Promise.all([getAssessmentPage(content, testId), getCanvasDue(content.course.id, "assessment", testId)]);
  if (!page) notFound();
  const { builder, settings } = page;
  const { test, placed, items } = builder;
  const printing = await getPrintInfo(test.id);
  const now = new Date().getTime();
  const unit = content.units.find((u) => u.id === placed.unitId);
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const started = builder.started;
  const byLabel = (x: { periodId: string }, y: { periodId: string }) =>
    (labelFor.get(x.periodId) ?? "").localeCompare(labelFor.get(y.periodId) ?? "", undefined, { numeric: true });

  // Questions tab: what it has, and what stops assigning.
  const picked = new Set(items.flatMap((i) => (i.kind === "question" ? [i.questionId] : [])));
  const heldHere = new Set(builder.heldHere);
  // Each passage group's size: a passage's questions are drawn together (passage-draw).
  const pools = new Map(
    builder.skills.map((s) => [
      s.id,
      drawGroups(s.questions.filter((q) => !picked.has(q.id) && (!q.held || heldHere.has(q.id))), (q) => q.passageId ?? null).map((g) => g.length),
    ]),
  );
  const drafts = new Set(builder.questions.filter((q) => q.status === "draft").map((q) => q.id));
  const blocker = assignBlocker(items, pools, drafts);
  const n = questionCount(items);
  const whenItOpens = whenOpen(page.rows, now);
  const [work, whoData] = await Promise.all([getOpenWork("test", test.id), getWho(courseId, "test", test.id, page.rows.map((r) => r.id))]);
  const { data: course } = await (await createClient()).from("courses").select("answer_feedback, show_questions_after_close").eq("id", courseId).maybeSingle();

  const categoryName = page.categories.find((c) => c.id === settings.categoryId)?.name ?? null;
  const assignedCount = builder.periods.length;
  const tab = parseTab(tabParam, assignedCount > 0);
  const statuses: Record<AssessmentTab, TabStatus> = {
    questions: blocker
      ? { tone: n === 0 ? "todo" : "warn", text: n === 0 ? "No questions yet" : blocker }
      : { tone: "done", text: `${questionsLabel(n)} · ${pointsLabel(totalPoints(items))}` },
    settings: { tone: "done", text: settingsSummary(settings.timeLimitMinutes, categoryName, page.categories.length > 0, settings.attemptsAllowed) },
    periods: assignedCount === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: statusTag(assignedCount) },
  };

  const semester = await getItemSemester(page.activityId);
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
    actions: <RowActions courseId={courseId} row={r} label={labelFor.get(r.periodId) ?? "A period"} testArchived={test.archived} now={now} />,
  }));

  // After assigning (§6): each period's stage and next step, and the header's most urgent thing.
  const results: ResultsRow[] = rows.map((r) => ({
    id: r.id,
    periodId: r.periodId,
    label: labelFor.get(r.periodId) ?? "A period",
    opensAt: r.opensAt,
    closesAt: r.closesAt,
    dueAt: r.dueAt,
    archived: r.archived,
    // Hidden scores wait for the teacher, whatever the setting.
    release: r.hidden ? "manual" : r.release,
    released: r.releasedAt !== null,
    stillTaking: r.stillTaking,
    counts: r.counts,
    showAnswers: r.showAnswers,
  }));
  const live = results.filter((r) => periodStage(r, now).stage === "live").map((r) => ({ periodId: r.periodId, label: r.label }));
  const attention = new Set(
    flags.flatMap((f) => (f.kind === "missing" && f.work.kind === "test" && f.work.testId === test.id ? [f.studentId] : [])),
  ).size;
  const primary = headerPrimary(live, attention, !test.archived && unassigned.length > 0);

  const duplicate = <ActionButton action={duplicateAssessment.bind(null, courseId, test.id)} label="Duplicate" pendingLabel="Duplicating…" />;
  // Print… (§11): any time, drafts included.
  const firstQuestion = items.flatMap((i) => (i.kind === "question" ? [i.questionId] : []))[0];
  const sampleQuestion = builder.questions.find((q) => q.id === firstQuestion);
  const print = (
    <PrintDialog
      courseId={courseId}
      testId={test.id}
      title={settings.title}
      hasRandomBlocks={printing.hasRandomBlocks}
      questionCount={printing.questionCount}
      draftCount={printing.draftCount}
      hasInstructions={instructionsHasContent(settings.instructionsHtml)}
      sheetCount={settings.sheets.length}
      sample={sampleQuestion ? { prompt: sampleQuestion.prompt, choices: [] } : null}
      sets={printing.sets}
    />
  );
  const more = test.archived ? (
    <ActionButton action={setTestArchived.bind(null, courseId, test.id, false)} label="Unarchive" pendingLabel="Unarchiving…" />
  ) : assignedCount > 0 ? (
    <MoreMenu>
      {duplicate}
      {print}
      <ActionButton
        action={setTestArchived.bind(null, courseId, test.id, true)}
        label="Archive"
        pendingLabel="Archiving…"
        confirmMessage={`Archive ${test.title}? Students stop seeing it; their work stays in Grades.`}
      />
    </MoreMenu>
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
    <SaveChanges
      courseId={courseId}
      kind="test"
      itemId={test.id}
      open={!test.archived && whenItOpens.open}
      opensAt={test.archived ? null : whenItOpens.opensAt}
      who={seenBy(rows.filter((r) => !r.archived && Date.parse(r.opensAt) <= now).map((r) => labelFor.get(r.periodId) ?? "A period"))}
      work={work}
    >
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
        notice={started && !test.archived ? await OnlyTestStudent({ kind: "test", itemId: test.id, periods: content.periods }) : null}
        previewHref={n > 0 ? testPreviewPath(courseId, test.id) : null}
        initialTab={tab}
        isNew={isNew}
        showTip={!tutorials.has("autosave_tip")}
        statuses={statuses}
        more={
          <>
            {(test.archived || assignedCount === 0) && print}
            {more}
          </>
        }
        primary={primary}
        above={{ settings: <TestAfterClose courseId={courseId} testId={test.id} title={settings.title} own={page.showAfterClose} course={course?.show_questions_after_close === true} /> }}
        panels={{
          questions: (
            <TestQuestions
              courseId={courseId}
              teacherId={user.id}
              testId={test.id}
              ownSkillId={test.ownSkillId}
              items={items}
              questions={builder.questions}
              skills={builder.skills}
              units={content.units.map((u) => ({ id: u.id, title: u.title }))}
              heldHere={builder.heldHere}
              locked={started || test.archived}
              word={kindLabel(test.kind).toLowerCase()}
              feedbackDefault={course?.answer_feedback === true}
            />
          ),
          settings: (
            <AssessmentSettingsTab
              key={page.version}
              courseId={courseId}
              testId={test.id}
              semesterRow={<SemesterRow courseId={courseId} activityId={page.activityId} semester={semester} disabled={test.archived} />}
              initial={settings}
              paper={page.onPaper && { numbers: page.onPaper.numbers, minutes: test.paperUploadMinutes }}
              defaults={page.defaults}
              backEarners={page.backEarners}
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
              {assignedCount > 0 && (
                <div className="mb-6 space-y-4">
                  <PeriodsResults
                    courseId={courseId}
                    testId={test.id}
                    rows={results}
                    now={now}
                    canAssignMore={!test.archived && unassigned.length > 0}
                    canShift={!test.archived && rows.some((r) => !r.archived && (r.closesAt === null || Date.parse(r.closesAt) > now))}
                    calendar={rows.some((r) => linkedFor.get(r.periodId) && r.rule !== null && r.rule !== "exact")}
                    archived={test.archived}
                  />
                  {started && <LockedQuestionsCard courseId={courseId} testId={test.id} summary={`${questionsLabel(n)}, ${pointsLabel(totalPoints(items))}`} />}
                </div>
              )}
              <WhoProvider kind="test" title={settings.title} data={whoData}>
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
                  canvasDue={canvasDue}
                  archived={test.archived}
                />
              </WhoProvider>
              {assignedCount > 0 && !test.archived && (
                <div className="mt-4">
                  <TestAlertsSetup variant="assigned" />
                </div>
              )}
            </>
          ),
        }}
      />
    </SaveChanges>
  );
}

/** A period's other actions (its main next step is in Periods & results): Close now, Release results early, Archive. */
function RowActions({
  courseId,
  row: p,
  label,
  testArchived,
  now,
}: {
  courseId: string;
  row: AssignedRow;
  label: string;
  testArchived: boolean;
  now: number;
}) {
  // "Release scores" is the period's next step once it has closed (manual); before that it can be released early here.
  const canRelease =
    !p.archived && !p.releasedAt && (p.hidden || p.release !== "on_submit") && periodStage({ ...p, release: p.hidden ? "manual" : p.release, released: false }, now).next !== "release";
  return (
    <>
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
      {!testArchived && !p.archived && p.counts.inProgress + p.counts.submitted === 0 && <UnassignButton courseId={courseId} kind="test" assignmentId={p.id} label={label} />}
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
