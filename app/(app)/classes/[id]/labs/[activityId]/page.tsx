import { ClassCrumbs } from "@/app/ui/class-crumbs";
import { EditorsOnly } from "@/app/ui/class-role";
import { AssignedWho, WhoProvider } from "@/app/ui/who";
import { NotGivenNote } from "@/app/ui/not-given-note";
import { getWho } from "@/lib/who-data";
import { OnlyTestStudent } from "@/app/ui/only-test-student";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { UnassignButton } from "@/app/ui/assign-button";
import { ToastProvider } from "@/app/ui/toast";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { AcceptLateWork, LabAssignForm, LabAssignmentEditForm, LabExtendForm } from "@/app/ui/lab-assignment-forms";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { WaiveLate } from "@/app/ui/waive-late";
import { deductionLabel } from "@/lib/late-policy";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { KindTag } from "@/app/ui/kind-tag";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassWork } from "@/lib/class-content";
import { getClassLab, type ClassLabDetail, type LabPeriodRow, type LabResultRow } from "@/lib/class-labs";
import { formatScore, labCountsText, labPeriodCounts, labStatusText, scorePending } from "@/lib/lab-grades";
import { removeLabActivity, setLabActivityArchived, setLabAssignmentArchived } from "@/lib/lab-actions";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { labRunHref, labSourceLine, reportHref } from "@/lib/labs/registry";
import { isReadLab } from "@/lib/labs/read";
import { labActivityPath, labProofsPath, studentPath } from "@/lib/paths";
import { getItemGrading } from "@/lib/class-grade-data";
import { getCourseDefaults } from "@/lib/gradebook-data";
import { getItemSemester } from "@/lib/semester-data";
import { GradeCategoryRow, PointsRow, SemesterRow } from "@/app/ui/item-grading";
import { getLesson } from "@/lib/lessons/catalog";
import { isLesson, labWord } from "@/lib/lessons/kind";
import { PageTabs } from "@/app/ui/page-tabs";
import { ClassLessonResults } from "@/app/ui/lessons/class-lesson-results";
import { LessonInside, lessonLine } from "@/app/ui/lessons/lesson-info";

export async function generateMetadata({ params }: PageProps<"/classes/[id]/labs/[activityId]">): Promise<Metadata> {
  const { id, activityId } = await params;
  const { teacherId } = await requireClassTeacher(id, "see");
  const lab = (await getClassWork(teacherId, id))?.labs.find((l) => l.activityId === activityId);
  return { title: labWord(lab?.labId) };
}

// A lab in its class (docs/redesign-phase-7-plan.md §2): one row per period
// (assign, dates, progress), then one period's results. Addressed by the
// activity, since the same lab can be in a class twice (decision 8).
export default function ClassLabPage({ params, searchParams }: PageProps<"/classes/[id]/labs/[activityId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, activityId }, query]) => (
          <ClassLab courseId={id} activityId={activityId} periodId={typeof query.period === "string" ? query.period : null} tab={typeof query.tab === "string" ? query.tab : typeof query.for === "string" ? "periods" : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function ClassLab({ courseId, activityId, periodId, tab: asked }: { courseId: string; activityId: string; periodId: string | null; tab: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const [content, defaults] = await Promise.all([getClassWork(teacherId, courseId), getCourseDefaults(courseId)]);
  if (!content) notFound();
  const detail = await getClassLab(content, activityId, periodId);
  if (!detail) notFound();
  const { lab, info, unit, periods, selected } = detail;
  const name = info?.name ?? lab.labId;
  const [grading, semester, whoData] = await Promise.all([
    getItemGrading(courseId, lab.activityId),
    getItemSemester(lab.activityId),
    getWho(courseId, "lab", lab.activityId, periods.flatMap((p) => (p.assignment ? [p.assignment.id] : []))),
  ]);
  const needsCategory = grading.categories.length > 0 && grading.categoryId === null;
  const lesson = getLesson(lab.labId);
  const what = lesson ? "lesson" : "lab";
  // A lesson's page has tabs. An address with a period, from Grades or Home, opens its results.
  const tab = asked === "periods" || asked === "results" ? asked : periodId ? "results" : "lesson";
  const page = labActivityPath(courseId, lab.activityId);
  const unassigned = periods.filter((p) => !p.assignment && !p.period.archived);

  return (
    <ToastProvider>
      <PageTop>
        <ClassCrumbs content={content} unitId={lab.unitId} item={{ id: lab.activityId, refId: lab.activityId, kind: "lab", title: name }} archived={lab.archived} />
        <div className="mt-1 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <KindTag kind={what} />
              <h1 className="page-title">{name}</h1>
              {lab.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {[unit?.title ?? "No unit", lesson ? `From STEMwise · ${lessonLine(lesson)}` : info ? labSourceLine(info) : "From STEMwise"].join(" · ")}
            </p>
            {info && <p className="mt-2 max-w-2xl text-slate-600">{info.teacherSummary}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {info?.status === "available" && (
              <a href={labRunHref(lab.labId, "guided", { preview: true, ...(usesBoneList(lab.labId) && { courseId }) })} className={secondaryButtonClass} data-testid="lab-preview">
                {lesson ? "Play it" : "Preview"}
              </a>
            )}
            {!lab.archived && <SeeAsStudent />}
            <EditorsOnly>{lab.archived ? null : lab.started ? (
              <ActionButton
                action={setLabActivityArchived.bind(null, courseId, lab.activityId, true)}
                label="Archive"
                pendingLabel="Archiving…"
                confirmMessage={`Archive ${name}? Students stop seeing it; their work stays in Grades.`}
              />
            ) : (
              <ActionButton
                action={removeLabActivity.bind(null, courseId, lab.activityId)}
                label="Remove from class"
                pendingLabel="Removing…"
                tone="danger"
                confirmMessage={`Remove ${name} from this class? Nobody has started it, so nothing is lost.`}
              />
            )}</EditorsOnly>
          </div>
        </div>
        {lesson && (
          <PageTabs
            label="Lesson"
            current={tab}
            shared
            tabs={[
              { id: "lesson", label: "Lesson", href: page },
              { id: "periods", label: "Periods & dates", href: `${page}?tab=periods` },
              { id: "results", label: "Results", href: `${page}?tab=results` },
            ]}
          />
        )}
      </PageTop>
      {lab.started && !lab.archived && <OnlyTestStudent kind="lab" itemId={lab.activityId} periods={content.periods} />}

      {lab.archived && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This {what} is archived. Students don&rsquo;t see it; their work stays in Grades.</span>
          <EditorsOnly>
          <ActionButton
            action={setLabActivityArchived.bind(null, courseId, lab.activityId, false)}
            label="Unarchive"
            pendingLabel="Unarchiving…"
            tone="primary"
          />
          </EditorsOnly>
        </div>
      )}

      {lesson && tab === "lesson" && (
        <div className="mt-6">
          <LessonInside lesson={lesson} />
        </div>
      )}
      {lesson && tab === "results" && (
        <div className="mt-6">
          {selected?.assignment ? (
            <ClassLessonResults courseId={courseId} lesson={lesson} detail={detail} row={selected} points={grading.points} />
          ) : (
            <Card title="Results">
              <p className="px-5 py-4 text-sm text-slate-600">
                No period has this lesson yet.{" "}
                <Link href={`${page}?tab=periods`} className="font-medium text-brand-700 underline underline-offset-2">
                  Assign it
                </Link>{" "}
                to see how students do.
              </p>
            </Card>
          )}
        </div>
      )}

      {(!lesson || tab === "periods") && (
      <div className="mt-8 space-y-6">
        <EditorsOnly>
        <Card title="In the class grade" description="The same for every period where it’s graded.">
          <div className="divide-y divide-slate-100 px-5" data-testid="lab-item-grading">
            <PointsRow courseId={courseId} activityId={lab.activityId} value={grading.points} disabled={lab.archived} />
            {grading.categories.length > 0 && (
              <GradeCategoryRow
                courseId={courseId}
                activityId={lab.activityId}
                categories={grading.categories}
                value={grading.categoryId}
                disabled={lab.archived}
              />
            )}
            <SemesterRow courseId={courseId} activityId={lab.activityId} semester={semester} disabled={lab.archived} />
          </div>
        </Card>
        </EditorsOnly>
        <WhoProvider kind="lab" title={name} data={whoData}>
          <Card title="Periods" description={lesson ? "Each period has its own dates." : isReadLab(lab.labId) ? "Each period has its own dates. You read each student’s proof before their score goes in Grades." : "Each period has its own dates. Students do an assigned lab in Guided mode."}>
            <ul className="divide-y divide-slate-100">
              {periods.map((row) => (
                <PeriodRow key={row.period.id} courseId={courseId} detail={detail} row={row} selected={selected?.period.id === row.period.id} needsCategory={needsCategory} />
              ))}
            </ul>
            <EditorsOnly>
            {!lab.archived && unassigned.length > 0 && info?.status === "available" && (
              <div className="border-t border-slate-100 p-5">
                <h3 className="text-sm font-semibold text-slate-900">
                  {unassigned.length === periods.filter((p) => !p.period.archived).length ? "Assign to periods" : "Assign to more periods"}
                </h3>
                <div className="mt-4">
                  <LabAssignForm
                    courseId={courseId}
                    activityId={lab.activityId}
                    periods={unassigned.map((p) => ({ id: p.period.id, label: p.period.label }))}
                    defaultGrading={defaults?.lab.lab_grading}
                    needsCategory={needsCategory}
                    lesson={lesson !== null}
                  />
                </div>
              </div>
            )}
            </EditorsOnly>
          </Card>
        </WhoProvider>

        {!lesson && selected?.assignment && <Results courseId={courseId} detail={detail} row={selected} />}
      </div>
      )}
    </ToastProvider>
  );
}

function PeriodRow({
  courseId,
  detail,
  row,
  selected,
  needsCategory,
}: {
  courseId: string;
  detail: ClassLabDetail;
  row: LabPeriodRow;
  selected: boolean;
  needsCategory: boolean;
}) {
  const a = row.assignment;
  const lesson = isLesson(detail.lab.labId);
  return (
    <li className="px-5 py-4 text-sm" data-testid="lab-period-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">
            {row.period.label}
            {a?.archived && <span className="ml-2 text-xs font-medium text-slate-500">Archived</span>}
          </p>
          {a ? (
            <>
              <p className="mt-0.5 text-slate-600">
                {a.graded ? (a.completion ? (lesson ? "Full points for finishing" : "Graded on completion") : "Graded on the score") : "Not graded"} · opens <LocalTime value={a.opensAt} dateOnly />
                {a.dueAt ? (
                  <>
                    {" "}
                    · due <LocalTime value={a.dueAt} />
                  </>
                ) : (
                  " · no due date"
                )}
              </p>
              {row.counts && <p className="mt-0.5 text-slate-500">{labCountsText(row.counts)}</p>}
            </>
          ) : (
            <p className="mt-0.5 text-slate-400">Not assigned yet</p>
          )}
        </div>
        {a && (
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            {(!selected || lesson) && (
              <Link
                href={labActivityPath(courseId, detail.lab.activityId, row.period.id)}
                className="rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-50"
              >
                Results
              </Link>
            )}
            <EditorsOnly>
            {!a.archived && row.counts && row.counts.done + row.counts.inProgress === 0 && (
              <UnassignButton courseId={courseId} kind="lab" assignmentId={a.id} label={row.period.label} />
            )}
            <ActionButton
              action={setLabAssignmentArchived.bind(null, courseId, a.id, !a.archived)}
              label={a.archived ? "Unarchive" : "Archive"}
              pendingLabel="Saving…"
              confirmMessage={a.archived ? undefined : `Archive this ${lesson ? "lesson" : "lab"} for ${row.period.label}? Students there stop seeing it.`}
            />
            </EditorsOnly>
          </div>
        )}
      </div>
      <EditorsOnly>
      {a && (
        <div className="mt-3">
          <AssignedWho courseId={courseId} assignmentId={a.id} periodId={row.period.id} label={row.period.label} usual={a} disabled={a.archived || detail.lab.archived} />
        </div>
      )}
      {a && !a.archived && !detail.lab.archived && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600 hover:text-slate-900">Edit dates and grading</summary>
          <div className="mt-3">
            <LabAssignmentEditForm
              courseId={courseId}
              labAssignmentId={a.id}
              opensAt={a.opensAt}
              dueAt={a.dueAt}
              graded={a.graded}
              completion={a.completion}
              started={detail.lab.started}
              needsCategory={needsCategory}
              lesson={lesson}
            />
          </div>
        </details>
      )}
      </EditorsOnly>
    </li>
  );
}

function Results({ courseId, detail, row }: { courseId: string; detail: ClassLabDetail; row: LabPeriodRow }) {
  const a = row.assignment!;
  const active = detail.results.filter((r) => !r.removed);
  const counts = labPeriodCounts(active.map((r) => ({ status: r.status, inProgress: r.inProgress, bestPct: r.bestPct })));
  return (
    <Card
      title={`${row.period.label} results`}
      description={labCountsText(counts)}
      action={
        isReadLab(detail.lab.labId) && active.some((r) => scorePending(r.status)) ? (
          <Link href={labProofsPath(courseId, detail.lab.activityId, row.period.id)} className={secondaryButtonClass} data-testid="read-proofs">
            Read the proofs
          </Link>
        ) : undefined
      }
    >
      {detail.results.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">No students in {row.period.label} yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="site-table w-full text-sm" data-testid="lab-results">
            <thead>
              <tr>
                <th className="px-5 py-2">Student</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Best score</th>
                <th className="px-3 py-2">Late</th>
                <th className="px-3 py-2">Last activity</th>
                <th className="px-5 py-2">
                  <span className="sr-only">Report and deadline</span>
                </th>
              </tr>
            </thead>
            <tbody className="text-slate-800">
              {detail.results.map((r) => (
                <ResultRow key={r.studentId} courseId={courseId} detail={detail} labAssignmentId={a.id} graded={a.graded} completion={a.completion} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <NotGivenNote assignmentId={a.id} />
    </Card>
  );
}

function ResultRow({
  courseId,
  detail,
  labAssignmentId,
  graded,
  completion,
  row: r,
}: {
  courseId: string;
  detail: ClassLabDetail;
  labAssignmentId: string;
  graded: boolean;
  /** Graded on completion: the score doesn't count, so the column shows "—" (the report still has it). */
  completion: boolean;
  row: LabResultRow;
}) {
  const shownScore = r.gradePct ?? r.bestPct;
  return (
    <tr data-testid="lab-result-row" className="align-top">
      <td className="px-5 py-2.5 font-medium">
        <Link href={studentPath(courseId, r.studentId)} className="text-slate-900 hover:text-brand-700">
          {r.name}
        </Link>
        {r.removed && <span className="ml-2 text-xs font-normal text-slate-500">Removed</span>}
      </td>
      <td className={`px-3 py-2.5 ${r.status === "missing" ? "font-semibold text-red-800" : r.status === "late" ? "font-semibold text-amber-800" : ""}`}>
        {labStatusText(r.status, false, isReadLab(detail.lab.labId))}
        {r.status === "late" && !r.removed && (
          <EditorsOnly>
            <AcceptLateWork courseId={courseId} labAssignmentId={labAssignmentId} studentId={r.studentId} name={r.name} />
          </EditorsOnly>
        )}
        {r.inProgress && r.status !== "in_progress" && <span className="block text-xs text-slate-500">Another attempt in progress</span>}
      </td>
      <td className="px-3 py-2.5 tabular-nums">
        {r.status === "excused"
          ? completion || r.bestPct === null
            ? "—"
            : `Scored ${formatScore(r.bestPct)}`
          : r.policyOn && (r.status === "missing" || r.status === "late") && r.gradePct !== null
          ? formatScore(r.gradePct)
          : completion
          ? "—"
          : r.status === "missing" || r.status === "late"
            ? "0%"
            : shownScore === null || scorePending(r.status)
              ? "—"
              : formatScore(shownScore)}
      </td>
      <td className="px-3 py-2.5 text-amber-800">
        {r.latePct === null ? (r.status === "late" ? "Late" : "") : formatScore(r.latePct)}
        {r.lateDeduction > 0 && (
          <span className="block text-xs font-medium" data-testid="late-deduction">
            {deductionLabel(r.lateDeduction)}
          </span>
        )}
        {r.lateWaived && r.status !== "excused" && <span className="block text-xs text-slate-500">Late deduction waived</span>}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">{r.lastActivityAt ? <LocalTime value={r.lastActivityAt} /> : "—"}</td>
      <td className="px-5 py-2.5 text-right">
        <div className="flex flex-col items-end gap-1">
          {r.status !== "excused" && r.policyOn && (r.lateDeduction > 0 || r.lateWaived) && !r.removed && (
            <WaiveLate courseId={courseId} kind="lab" itemId={labAssignmentId} studentId={r.studentId} waived={r.lateWaived} />
          )}
          {graded && !r.removed && (
            <ExcuseButton
              courseId={courseId}
              activityId={detail.lab.activityId}
              studentId={r.studentId}
              name={r.name}
              title={detail.info?.name ?? "this lab"}
              excused={r.status === "excused"}
            />
          )}
          {r.reportAttemptId && (
            <Link href={reportHref(detail.lab.labId, r.reportAttemptId)} className="font-medium whitespace-nowrap text-brand-700 hover:text-brand-900">
              {isReadLab(detail.lab.labId) && scorePending(r.status) ? "Read the proof" : "View report"}
            </Link>
          )}
          <EditorsOnly>
          {graded && !r.removed && r.status !== "excused" && (
            <details className="text-left">
              <summary className="cursor-pointer text-xs font-medium text-slate-600 hover:text-slate-900">
                {r.extendedTo ? (
                  <>
                    Extended to <LocalTime value={r.extendedTo} dateOnly />
                  </>
                ) : (
                  "Extend deadline"
                )}
              </summary>
              <div className="mt-2">
                <LabExtendForm courseId={courseId} labAssignmentId={labAssignmentId} studentId={r.studentId} extendedTo={r.extendedTo} />
              </div>
            </details>
          )}
          </EditorsOnly>
        </div>
      </td>
    </tr>
  );
}
