import Link from "next/link";
import { ObservedNews } from "@/app/ui/class-news/observed-news";
import { DismissItem, PutBackButton } from "@/app/ui/home/dismiss";
import { EmptyLine, HomeColumns, HomePanel, RowList, SeeAll, homeLink, rowLink } from "@/app/ui/home/panels";
import { Today } from "@/app/ui/home/times";
import { DateTile } from "@/app/ui/key-date";
import { KindIcon } from "@/app/ui/kind-tag";
import { LocalTime } from "@/app/ui/local-time";
import { ObservedClasses } from "@/app/ui/observed-classes";
import { AddWithCode } from "@/app/ui/observers/code-form";
import { observedStudent } from "@/app/ui/observers/observed-page";
import { OfficeLine } from "@/app/ui/observers/office-contact";
import { RememberStudent } from "@/app/ui/observers/remember-student";
import { StudentStrip } from "@/app/ui/observers/student-strip";
import { PageTop } from "@/app/ui/page-top";
import { PastClasses } from "@/app/ui/past-classes";
import { AttendancePanel, ConductPanel } from "@/app/ui/record/panels";
import { SubmitWord } from "@/app/ui/submit-by";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import { ToastProvider } from "@/app/ui/toast";
import { getObservedGrades } from "@/lib/class-grade-data";
import { recordLooks, type AbsentLook, type ConductLook } from "@/lib/student-record";
import { getStudentRecord } from "@/lib/student-record-data";
import { firstNameOf, whose } from "@/lib/class-overview";
import { getObservedWork, getScoreNotes, splitDue, type FamilyDueItem } from "@/lib/family";
import { getHomeDismissals, stillDismissed } from "@/lib/home-dismissals";
import { lastStudent } from "@/lib/observed-student";
import { gradeDrops, HOME_MOST, missingWork, newScores, progressWord, within, type Look, type NewScore, type ObservedWork } from "@/lib/observer-home";
import { familyClassPath, familyGradesPath, observedPath, recordPath } from "@/lib/paths";

// An observer's Home (docs/observers-design.md): one student at a time, and
// always plain whose page it is. An observer is anyone the school office
// invited: a parent, a guardian, a tutor. In the code and the database the
// role is still "parent" and the addresses /family. Read-only.

/** Home, on the student they looked at last. */
export async function ObserverHome() {
  const student = await lastStudent();
  return student ? <ObservedStudentHome studentId={student.id} /> : <NoStudents />;
}

export async function ObservedStudentHome({ studentId }: { studentId: string }) {
  const { view, students } = await observedStudent(studentId);
  const [{ grades, past }, work, notes, dismissals, record] = await Promise.all([getObservedGrades(studentId), getObservedWork(studentId), getScoreNotes(studentId), getHomeDismissals(), getStudentRecord(studentId)]);
  const now = new Date().getTime();
  const missing = missingWork(view.classes, work, grades);
  const looks: Look[] = [...recordLooks(record), ...missing, ...gradeDrops(view.classes, grades, now)];
  const keyOf = (l: Look) => `${studentId}:${l.key}`;
  const dismissed = looks.filter((l) => stillDismissed(dismissals, "observed", keyOf(l), latestOf(l)));
  const need = looks.filter((l) => !dismissed.includes(l));
  const scores = newScores(view.classes, grades, notes, now);
  const soon = within(splitDue(view.due).coming, 7, now);
  const byId = new Map(work.map((w) => [w.id, w]));
  const first = firstNameOf(view.name);

  return (
    <ToastProvider>
      <div data-testid="observer-home">
        <RememberStudent id={studentId} />
        <StudentStrip students={students} current={studentId} />
        <PageTop>
          <h1 className="page-title">{view.name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            <Today /> · You can look, not change anything.
          </p>
        </PageTop>
        <HomeColumns
          main={
            <>
              <HomePanel title="Needs a look" order={1} testId="needs-a-look" count={<ToGradeCount count={need.length} what="to look at" />}>
                {need.length > 0 ? (
                  <RowList>
                    {need.map((l) => (
                      <LookRow key={l.key} l={l} studentId={studentId} action={<DismissItem kind="observed" id={keyOf(l)} name={nameOf(l)} small />} />
                    ))}
                  </RowList>
                ) : (
                  <EmptyLine>{dismissed.length > 0 ? "Nothing else needs a look." : `Nothing is missing for ${first}, and no grade has dropped this week.`}</EmptyLine>
                )}
                {dismissed.length > 0 && (
                  <details className="border-t border-itemline" data-testid="dismissed-looks">
                    <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-brand-700 underline underline-offset-2">Dismissed ({dismissed.length})</summary>
                    <RowList>
                      {dismissed.map((l) => (
                        <LookRow key={l.key} l={l} studentId={studentId} action={<PutBackButton id={dismissals.find((d) => d.kind === "observed" && d.key === keyOf(l))!.id} name={nameOf(l)} />} />
                      ))}
                    </RowList>
                  </details>
                )}
              </HomePanel>
              <HomePanel title={`${whose(view.name)} classes`} order={2} testId="observed-classes">
                <ObservedClasses studentId={studentId} classes={view.classes} grades={grades} missing={missing} now={now} />
                {view.classes.length > 0 && (
                  <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-itemline px-4 py-2.5 text-sm">
                    <Link href={observedPath(studentId, "grades")} className={homeLink}>
                      See {whose(view.name)} grades over time
                    </Link>
                    <Link href={observedPath(studentId, "skills")} className={homeLink}>
                      See {whose(view.name)} skills
                    </Link>
                  </p>
                )}
              </HomePanel>
              {record && <AttendancePanel key={`attendance:${studentId}`} record={record} student={{ id: studentId, name: view.name }} order={3} />}
              {record?.conduct && <ConductPanel key={`conduct:${studentId}`} record={record} student={{ id: studentId, name: view.name }} order={4} />}
              <PastClasses
                title={`${whose(view.name)} past years`}
                note={`You see what ${first} sees. You can look, not change anything.`}
                classes={view.past.map((c) => ({ id: `${c.courseId}:${c.period}`, courseId: c.courseId, name: c.course, teacher: c.teacher, period: c.period, schoolYear: c.schoolYear, href: familyGradesPath(studentId, c.courseId) }))}
                grades={past}
                className="order-8"
              />
            </>
          }
          side={
            <>
              <HomePanel title="Coming up" order={5} testId="coming-up">
                {soon.length > 0 ? (
                  <>
                  <SubmitHeading />
                  <RowList>
                    {soon.slice(0, HOME_MOST.coming).map((d) => (
                      <ComingRow key={`${d.kind}:${d.id}`} d={d} work={byId} studentId={studentId} />
                    ))}
                  </RowList>
                  </>
                ) : (
                  <EmptyLine>Nothing due this week.</EmptyLine>
                )}
                <SeeAll href={observedPath(studentId, "coming-up")}>See the next three weeks</SeeAll>
              </HomePanel>
              <HomePanel title="New scores" order={6} testId="new-scores">
                {scores.length > 0 ? (
                  <RowList>
                    {scores.slice(0, HOME_MOST.scores).map((s) => (
                      <ScoreRow key={s.id} s={s} studentId={studentId} />
                    ))}
                  </RowList>
                ) : (
                  <EmptyLine>No new scores this week.</EmptyLine>
                )}
                {scores.length > HOME_MOST.scores && (
                  <p className="border-t border-itemline px-4 py-2.5 text-sm text-slate-600">
                    {scores.length - HOME_MOST.scores} more this week. Open a class to see all its scores.
                  </p>
                )}
              </HomePanel>
              <ObservedNews studentId={studentId} order={7} />
            </>
          }
        />
      </div>
    </ToastProvider>
  );
}

const nameOf = (l: Look) => (l.type === "drop" ? `${l.course} grade` : l.title);
/** Something newer than this brings a dismissed row back. An absence or a report has its own key instead. */
const latestOf = (l: Look) => (l.type === "drop" ? l.latest : l.type === "missing" ? l.dueAt : null);

/** An unexcused absence or a conduct report. */
function RecordRow({ l, studentId, action }: { l: AbsentLook | ConductLook; studentId: string; action: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3" data-testid="look">
      <div className="flex min-w-0 gap-3">
        <span className="pt-0.5 text-navy">
          <svg viewBox="0 0 16 16" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={l.type === "absent" ? "M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3" : "M2.5 3h11v8H7.5l-3 2.5V11h-2z"} />
          </svg>
        </span>
        <div className="min-w-0">
          <Link href={recordPath(studentId, l.type === "absent" ? "attendance" : "conduct", l.classId)} className={rowLink}>
            {l.title}
          </Link>
          {l.type === "absent" ? (
            <>
              <p className="mt-0.5 text-slate-600">
                <strong className="text-red-800">Unexcused</strong> · {l.when}
              </p>
              <p className="mt-0.5 text-slate-900">{l.guardian ? "If you know why, tell the school office." : "See what the class did that day."}</p>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-slate-600">
                {l.where} · {l.when}
              </p>
              {l.consequence && <p className="mt-0.5 text-slate-900">Consequence: {l.consequence}</p>}
            </>
          )}
        </div>
      </div>
      {action}
    </li>
  );
}

function LookRow({ l, studentId, action }: { l: Look; studentId: string; action: React.ReactNode }) {
  if (l.type === "absent" || l.type === "conduct") return <RecordRow l={l} studentId={studentId} action={action} />;
  const grades = familyGradesPath(studentId, l.courseId);
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3" data-testid="look">
      <div className="flex min-w-0 gap-3">
        <span className="pt-0.5 text-navy">{l.type === "drop" ? <DownIcon /> : <KindIcon kind={l.lesson ? "lesson" : l.kind === "quiz" ? "test" : l.kind} />}</span>
        <div className="min-w-0">
          <Link href={l.type === "drop" || l.graded ? grades : familyClassPath(studentId, l.courseId)} className={rowLink}>
            {l.type === "drop" ? `${l.course} grade went down ${l.by}%` : l.title}
          </Link>
          {l.type === "drop" ? (
            <>
              <p className="mt-0.5 text-slate-600">
                {l.course} · now {l.now}
              </p>
              {l.from && <p className="mt-0.5 text-slate-900">Mostly from {l.from}</p>}
            </>
          ) : (
            <>
              <p className="mt-0.5 text-slate-600">
                {l.course} · <strong className="text-red-800">Missing</strong>
                {l.dueAt && (
                  <>
                    {" "}
                    · was due <LocalTime value={l.dueAt} weekday />
                  </>
                )}
              </p>
              {l.canHandIn !== null && <p className="mt-0.5 text-slate-900">{l.canHandIn ? (l.lesson ? "Can still be finished" : "Can still be handed in") : l.lesson ? "Can’t be finished anymore" : "Can’t be handed in anymore"}</p>}
            </>
          )}
        </div>
      </div>
      {action}
    </li>
  );
}

function DownIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 4.5l4 4 2.5-2.5 4.5 5M13.5 7.5V11H10" />
    </svg>
  );
}

function ScoreRow({ s, studentId }: { s: NewScore; studentId: string }) {
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-2.5" data-testid="new-score">
      <div className="min-w-0">
        <Link href={familyGradesPath(studentId, s.courseId)} className={rowLink}>
          {s.title}
        </Link>
        <p className="text-slate-600">{s.course}</p>
        {s.note && <p className="text-slate-900">{s.note}</p>}
      </div>
      <p className="shrink-0 text-right">
        <strong className="block text-base tabular-nums">{s.percent}</strong>
        {s.points && <span className="text-slate-600 tabular-nums">{s.points}</span>}
      </p>
    </li>
  );
}

/** The heading over how each one is submitted. Each row says it itself to a screen reader. */
export const SubmitHeading = () => (
  <p className="border-b border-slate-200 px-4 py-1.5 text-right text-xs font-semibold text-slate-600" aria-hidden="true">
    Submit
  </p>
);

export function ComingRow({ d, work, studentId }: { d: FamilyDueItem; work: ReadonlyMap<string, ObservedWork>; studentId: string }) {
  const test = d.kind === "quiz" || d.kind === "test";
  return (
    <li className="flex items-center gap-4 px-4 py-2.5" data-testid="coming-row">
      <DateTile at={d.at} on={null} strong={test} />
      <div className="min-w-0">
        <Link href={familyClassPath(studentId, d.courseId)} className={rowLink}>
          {d.title}
        </Link>
        <p className="text-slate-600">{d.className}</p>
        <p className="text-slate-900">{progressWord(d, work)}</p>
      </div>
      <SubmitWord by={d.submitBy} className="ml-auto max-w-28 shrink-0 text-right text-slate-900" />
    </li>
  );
}

/** Signed in as an observer with nobody to follow yet: the invitation's code, or the office. */
async function NoStudents() {
  return (
    <div data-testid="observer-home">
      <PageTop>
        <h1 className="page-title">Your students</h1>
      </PageTop>
      <section className="panel max-w-xl overflow-hidden" aria-labelledby="no-students">
        <h2 id="no-students" className="bar px-4 py-2 text-lg font-bold">
          No students yet
        </h2>
        <div className="space-y-3 px-4 py-4 text-sm">
          <p>The school office connects you to your students. If you have an invitation, enter its code here.</p>
          <AddWithCode />
          <OfficeLine before="No code?" />
        </div>
      </section>
    </div>
  );
}
