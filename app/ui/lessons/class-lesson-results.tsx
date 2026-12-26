import Link from "next/link";
import { Card } from "@/app/ui/card";
import { EditorsOnly } from "@/app/ui/class-role";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { AcceptLateWork, LabExtendForm } from "@/app/ui/lab-assignment-forms";
import { ChemText } from "@/app/ui/lessons/chem-text";
import { LocalTime } from "@/app/ui/local-time";
import { NotGivenNote } from "@/app/ui/not-given-note";
import { WaiveLate } from "@/app/ui/waive-late";
import type { ClassLabDetail, LabPeriodRow, LabResultRow } from "@/lib/class-labs";
import { labDone, labPeriodCounts, labStatusText } from "@/lib/lab-grades";
import { reportHref } from "@/lib/labs/registry";
import { deductionLabel } from "@/lib/late-policy";
import { skillName, type LessonEntry } from "@/lib/lessons/catalog";
import { getClassTries, type ClassTry } from "@/lib/lessons/report";
import { skillResults } from "@/lib/lessons/skill-results";
import { FINAL_COUNT } from "@/lib/lessons/types";
import { labActivityPath, studentPath } from "@/lib/paths";

// How a period did on a lesson: what to go over in class first, then what
// they wrote, then every student (docs/lessons-design.md).

const EXPLANATIONS_FIRST = 3;
const whole = (n: number) => `${Math.round(n)}%`;

export async function ClassLessonResults({ courseId, lesson, detail, row, points }: { courseId: string; lesson: LessonEntry; detail: ClassLabDetail; row: LabPeriodRow; points: number }) {
  const a = row.assignment!;
  const active = detail.results.filter((r) => !r.removed);
  // The Test student and anyone who left aren't in `active`, so they aren't counted here either.
  const inClass = new Set(active.map((r) => r.studentId));
  const tries = await getClassTries(lesson.id, a.id);
  const mine = tries.filter((t) => inClass.has(t.studentId));
  const finished = mine.filter((t) => t.status === "handed_in");
  const counts = labPeriodCounts(active.map((r) => ({ status: r.status, inProgress: r.inProgress, bestPct: r.bestPct })));
  const waiting = active.filter((r) => r.status === "not_started" || (r.status === "missing" && !r.inProgress));
  const nameOf = new Map(detail.results.map((r) => [r.studentId, r.name]));
  const skills = skillResults(mine);
  // Each student's latest explanation.
  const written = [...new Map(finished.filter((t) => t.why).map((t) => [t.studentId, t])).values()].sort((x, y) => (nameOf.get(x.studentId) ?? "").localeCompare(nameOf.get(y.studentId) ?? ""));
  const assigned = detail.periods.filter((p) => p.assignment);

  return (
    <div className="space-y-5" data-testid="lesson-results">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {assigned.length > 1 && (
          <nav aria-label="Period" className="flex flex-wrap gap-2">
            {assigned.map((p) => (
              <Link key={p.period.id} href={`${labActivityPath(courseId, detail.lab.activityId, p.period.id)}&tab=results`} aria-current={p === row ? "page" : undefined} className={`btn btn-small ${p === row ? "btn-main" : "btn-plain"}`}>
                {p.period.label}
              </Link>
            ))}
          </nav>
        )}
        <p className="text-sm text-slate-600">
          {assigned.length > 1 ? "" : `${row.period.label} · `}
          {a.dueAt ? (
            <>
              Due <LocalTime value={a.dueAt} />
            </>
          ) : (
            "No due date"
          )}
          {" · "}
          {a.graded ? `${a.completion ? "Full points for finishing" : "Graded on the score"} · ${points} ${points === 1 ? "point" : "points"}` : "Not graded"}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat name="Finished" value={`${counts.done} of ${counts.students}`} note={counts.inProgress ? `${counts.inProgress} in progress` : null} />
        <Stat
          name="Not started"
          value={String(waiting.length)}
          note={
            waiting.length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium text-brand-700 underline underline-offset-2">See who</summary>
                <ul className="mt-1 text-slate-900">
                  {waiting.map((r) => (
                    <li key={r.studentId}>{r.name}</li>
                  ))}
                </ul>
              </details>
            )
          }
        />
        <Stat name="Average" value={counts.average === null ? "None yet" : whole(counts.average)} note={counts.average === null ? null : "best scores so far"} />
        <Stat name="Explanations" value={String(written.length)} note={written.length > 0 ? "not scored" : null} />
      </dl>

      <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Card title="What to go over in class" description={skills.length ? `Right on the first try, of the ${new Set(finished.filter((t) => t.number === 1).map((t) => t.studentId)).size} who finished. Hardest first.` : undefined}>
          {skills.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-600">This fills in once someone finishes the six questions.</p>
          ) : (
            <ul className="divide-y divide-slate-200" data-testid="lesson-skills">
              {skills.map((s) => {
                const pct = Math.round((s.right / s.of) * 100);
                return (
                  <li key={s.skill} className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_8rem_4.5rem]">
                    <span className="min-w-0">
                      <b className="text-slate-900">{skillName(lesson, s.skill)}</b>
                      {s.common && (
                        <span className="block text-xs text-slate-600">
                          <ChemText>{s.common}</ChemText>
                        </span>
                      )}
                    </span>
                    <span className="hidden h-2 overflow-hidden rounded-full bg-slate-200 sm:block" aria-hidden="true">
                      <span className={`block h-full rounded-full ${pct < 70 ? "bg-amber-700" : "bg-accent-600"}`} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-right text-slate-700 tabular-nums">
                      {s.right} of {s.of}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="In their own words" description="Not scored">
          {written.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-600">After the six questions, each student explains someone’s mistake. What they write shows here.</p>
          ) : (
            <div className="space-y-3 px-5 py-3 text-sm" data-testid="lesson-explanations">
              {written.slice(0, EXPLANATIONS_FIRST).map((t) => (
                <Explanation key={t.attemptId} t={t} name={nameOf.get(t.studentId) ?? "Student"} />
              ))}
              {written.length > EXPLANATIONS_FIRST && (
                <details>
                  <summary className="cursor-pointer font-medium text-brand-700 underline underline-offset-2">Read {written.length - EXPLANATIONS_FIRST} more</summary>
                  <div className="mt-3 space-y-3">
                    {written.slice(EXPLANATIONS_FIRST).map((t) => (
                      <Explanation key={t.attemptId} t={t} name={nameOf.get(t.studentId) ?? "Student"} />
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </Card>
      </div>

      <Card title="Students" description={`${counts.students} in ${row.period.label}`}>
        {detail.results.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-600">No students in {row.period.label} yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="site-table w-full text-sm" data-testid="lab-results">
              <thead>
                <tr>
                  <th className="px-5 py-2">Student</th>
                  <th className="px-3 py-2">Where they are</th>
                  <th className="px-3 py-2">Best score</th>
                  <th className="px-3 py-2">Tries</th>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-5 py-2">
                    <span className="sr-only">Their work and deadline</span>
                  </th>
                </tr>
              </thead>
              <tbody className="text-slate-800">
                {detail.results.map((r) => (
                  <StudentRow key={r.studentId} courseId={courseId} lesson={lesson} detail={detail} labAssignmentId={a.id} graded={a.graded} row={r} tries={tries.filter((t) => t.studentId === r.studentId)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <NotGivenNote assignmentId={a.id} />
      </Card>
    </div>
  );
}

function Stat({ name, value, note }: { name: string; value: string; note: React.ReactNode }) {
  return (
    <div className="panel px-4 py-2.5">
      <dt className="text-sm text-slate-600">{name}</dt>
      <dd className="text-2xl font-bold text-navy tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-slate-600">{note}</dd>}
    </div>
  );
}

function Explanation({ t, name }: { t: ClassTry; name: string }) {
  return (
    <div className="border-l-3 border-accent-600 pl-3">
      <p className="text-xs text-slate-600">{t.why!.asked}</p>
      <p className="whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere]">{t.why!.text}</p>
      <p className="text-xs text-slate-600">
        {name}
        {t.why!.help && " · looked at an example first"}
      </p>
    </div>
  );
}

/** Where a student is: finished, on a part, or not started. */
function Place({ lesson, r, tries }: { lesson: LessonEntry; r: LabResultRow; tries: ClassTry[] }) {
  const now = tries.findLast((t) => t.status === "in_progress");
  const parts = lesson.lesson.parts;
  const at = now ? Math.max(0, parts.indexOf(now.place ?? "")) : 0;
  const on = now && `${parts[at]}, part ${at + 1} of ${parts.length}`;
  const stopped = now && (
    <span className="block text-xs text-slate-600">
      Last there <LocalTime value={now.lastAt} />
    </span>
  );
  if (on && !labDone(r.status) && r.status !== "excused") {
    return (
      <>
        {r.status === "missing" && <b className="text-red-800">Missing · </b>}
        On {on}
        {stopped}
      </>
    );
  }
  const tone = r.status === "missing" ? "font-semibold text-red-800" : r.status === "late" || r.status === "late_score_pending" ? "font-semibold text-amber-800" : labDone(r.status) ? "font-semibold text-accent-700" : "";
  const word = r.status === "late" ? "Finished late" : labDone(r.status) ? "Finished" : labStatusText(r.status, true);
  return (
    <>
      <span className={tone}>{word}</span>
      {on && <span className="block text-xs text-slate-600">Trying again</span>}
    </>
  );
}

function StudentRow({
  courseId,
  lesson,
  detail,
  labAssignmentId,
  graded,
  row: r,
  tries,
}: {
  courseId: string;
  lesson: LessonEntry;
  detail: ClassLabDetail;
  labAssignmentId: string;
  graded: boolean;
  row: LabResultRow;
  tries: ClassTry[];
}) {
  const done = tries.filter((t) => t.status === "handed_in");
  const best = done.length ? Math.max(...done.map((t) => t.right)) : null;
  const minutes = tries.reduce((n, t) => n + t.minutes, 0);
  const work = r.reportAttemptId ?? tries.at(-1)?.attemptId ?? null;
  return (
    <tr data-testid="lab-result-row" className="align-top">
      <td className="px-5 py-2.5 font-medium">
        <Link href={studentPath(courseId, r.studentId)} className="text-slate-900 hover:text-brand-700">
          {r.name}
        </Link>
        {r.removed && <span className="ml-2 text-xs font-normal text-slate-600">Removed</span>}
      </td>
      <td className="px-3 py-2.5">
        <Place lesson={lesson} r={r} tries={tries} />
        {r.status === "late" && !r.removed && (
          <EditorsOnly>
            <AcceptLateWork courseId={courseId} labAssignmentId={labAssignmentId} studentId={r.studentId} name={r.name} />
          </EditorsOnly>
        )}
        {r.lateDeduction > 0 && (
          <span className="block text-xs font-medium text-amber-800" data-testid="late-deduction">
            {deductionLabel(r.lateDeduction)}
          </span>
        )}
        {r.lateWaived && r.status !== "excused" && <span className="block text-xs text-slate-600">Late deduction waived</span>}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
        {best === null ? (
          "—"
        ) : (
          <>
            <b>
              {best} of {FINAL_COUNT}
            </b>{" "}
            · {whole((best / FINAL_COUNT) * 100)}
          </>
        )}
      </td>
      <td className="px-3 py-2.5 tabular-nums">{done.length || "—"}</td>
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{tries.length ? `${Math.max(1, minutes)} min` : "—"}</td>
      <td className="px-5 py-2.5 text-right">
        <div className="flex flex-col items-end gap-1">
          {work && (
            <Link href={reportHref(lesson.id, work)} className="font-medium whitespace-nowrap text-brand-700 underline underline-offset-2" aria-label={`See ${r.name}’s work`}>
              See work
            </Link>
          )}
          {r.status !== "excused" && r.policyOn && (r.lateDeduction > 0 || r.lateWaived) && !r.removed && (
            <WaiveLate courseId={courseId} kind="lab" itemId={labAssignmentId} studentId={r.studentId} waived={r.lateWaived} />
          )}
          {graded && !r.removed && <ExcuseButton courseId={courseId} activityId={detail.lab.activityId} studentId={r.studentId} name={r.name} title={lesson.name} excused={r.status === "excused"} />}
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
