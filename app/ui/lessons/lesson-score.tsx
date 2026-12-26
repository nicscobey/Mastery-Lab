import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { ChemText } from "@/app/ui/lessons/chem-text";
import { pointsWord } from "@/app/ui/lessons/lesson-start";
import { LocalTime } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { ItemSteps } from "@/app/ui/student-item-steps";
import type { CurrentUser } from "@/lib/auth";
import { formatScore } from "@/lib/lab-grades";
import { labPageHref, labRunHref, reportHref } from "@/lib/labs/registry";
import { skillName, type LessonEntry } from "@/lib/lessons/catalog";
import type { AnswerResult } from "@/lib/lessons/final";
import { getTries, getTry, type LessonTry } from "@/lib/lessons/report";
import { FINAL_COUNT } from "@/lib/lessons/types";
import { labActivityPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// How one attempt at a lesson went: the student's score page, right after the
// sixth question and any time later, and their teacher's page for that student.

type Placed = { assignment_id: string | null; lab_assignments: { activity_id: string; class_id: string; graded: boolean; completion: boolean; classes: { course_id: string; name: string } | null } | null };

export async function LessonScorePage({ lesson, attemptId, practiced, user }: { lesson: LessonEntry; attemptId: string; practiced: string[]; user: CurrentUser }) {
  const supabase = await createClient({ showTestStudent: true });
  const [one, { data: link }] = await Promise.all([
    getTry(lesson.id, attemptId),
    supabase
      .from("lab_attempts")
      .select("assignment_id, lab_assignments(activity_id, class_id, graded, completion, classes(course_id, name))")
      .eq("id", attemptId)
      .maybeSingle(),
  ]);
  if (!one) notFound();
  const placed = link as unknown as Placed | null;
  const assignmentId = placed?.assignment_id ?? null;
  const tries = assignmentId ? await getTries(lesson.id, assignmentId, one.studentId) : [one];
  const shown = tries.find((t) => t.attemptId === attemptId) ?? one;
  if (one.studentId !== user.id) return <ForTeacher lesson={lesson} placed={placed} tries={tries} studentId={one.studentId} />;
  return <ForStudent lesson={lesson} placed={placed} assignmentId={assignmentId} tries={tries} shown={shown} practiced={practiced} />;
}

/* ---------- The student ---------- */

async function ForStudent({
  lesson,
  placed,
  assignmentId,
  tries,
  shown,
  practiced,
}: {
  lesson: LessonEntry;
  placed: Placed | null;
  assignmentId: string | null;
  tries: LessonTry[];
  shown: LessonTry;
  practiced: string[];
}) {
  const start = labPageHref(lesson.id, assignmentId);
  const top = (
    <PageTop>
      <Link href={start} className="text-sm font-medium text-slate-600 hover:text-slate-900" data-testid="report-back">
        &larr; {lesson.name}
      </Link>
      <h1 className="mt-1 page-title">How you did</h1>
    </PageTop>
  );
  if (shown.status !== "handed_in") {
    return (
      <>
        {top}
        <Card className="mt-6 p-5">
          <p className="text-slate-700">You haven’t finished this one yet. Your score shows here once you’ve answered all six questions.</p>
        </Card>
      </>
    );
  }
  const supabase = await createClient();
  const a = placed?.lab_assignments ?? null;
  const [{ data: mine }, { data: item }] = await Promise.all([
    assignmentId ? supabase.from("my_lab_assignments").select("effective_due_at, status, excused").eq("lab_assignment_id", assignmentId).maybeSingle() : { data: null },
    a?.graded ? supabase.from("activities").select("points").eq("id", a.activity_id).maybeSingle() : { data: null },
  ]);
  const due = (mine?.effective_due_at as string | null | undefined) ?? null;
  const late = Boolean(a?.graded && due && shown.endedAt && Date.parse(shown.endedAt) > Date.parse(due));
  const points = item ? Number(item.points) : null;
  const best = Math.max(...tries.filter((t) => t.status === "handed_in").map((t) => t.right));
  const open = Boolean(mine) && mine?.excused !== true;

  // What to practice: each missed skill once, in the order asked.
  const missed = [...new Set(shown.results.flatMap((r) => r.missed))].filter((s) => lesson.lesson.skills.some((x) => x.id === s));
  const left = missed.filter((s) => !practiced.includes(s));
  const practice = (skill: string) => `${labRunHref(lesson.id, "guided")}&attempt=${shown.attemptId}&practice=${skill}${practiced.length ? `&practiced=${practiced.join(",")}` : ""}`;
  const again = labRunHref(lesson.id, "guided", { assignment: assignmentId, startNew: true });

  const full = a?.graded && a.completion && !late;
  const title = full ? `Finished! ${points === null ? "Full points" : `${points} of ${pointsWord(points)}`}` : `You got ${shown.right} of ${FINAL_COUNT}`;
  const need = missed.length === 1 ? "this skill needs" : "these skills need";
  const said = (() => {
    const score = `You got ${shown.right} of ${FINAL_COUNT} questions right.`;
    if (late) return `${score} You finished after the due date. Your teacher sees that it was late.`;
    if (full) return missed.length ? `${score} That doesn’t change your points, but ${need} another look.` : `${score} You know this well.`;
    if (!a?.graded) return missed.length ? `This doesn’t count for a grade. ${need[0].toUpperCase()}${need.slice(1)} another look.` : "You know this well.";
    if (shown.right === FINAL_COUNT) return "That’s a perfect score.";
    return `That’s ${formatScore(Math.round((shown.right / FINAL_COUNT) * 1000) / 10)}.${best > shown.right ? ` Your best is ${best} of ${FINAL_COUNT}, and that’s the one that counts.` : ""} You can try six new questions, and a lower score never brings your best one down.`;
  })();

  return (
    <>
      {top}
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <Card title={title}>
            <div className="space-y-3 px-5 py-4 text-sm text-slate-700" data-testid="lesson-score">
              <p>
                {tries.length > 1 && <b className="text-slate-900">Try {shown.number}. </b>}
                {said}
              </p>
              {shown.endedAt && (
                <p className="text-slate-600">
                  Finished <LocalTime value={shown.endedAt} />
                </p>
              )}
              {open && !shown.why && (
                <Message kind="info" title="One thing left">
                  <p>You haven’t said why that last work was wrong. It isn’t scored, but your teacher reads it.</p>
                  <a href={`${labRunHref(lesson.id, "guided")}&attempt=${shown.attemptId}`} className={`${smallSecondaryButtonClass} mt-2`} data-testid="lesson-explain">
                    Write it now
                  </a>
                </Message>
              )}
              {open && (
                <div className="flex flex-wrap gap-2">
                  {left.length > 0 && (
                    <a href={practice(left[0])} className={primaryButtonClass} data-testid="lesson-practice">
                      {left.length < missed.length ? `Practice next: ${skillName(lesson, left[0])}` : missed.length === 1 ? "Practice this skill first" : `Practice these ${missed.length} first`}
                    </a>
                  )}
                  <a href={again} className={left.length ? secondaryButtonClass : primaryButtonClass} data-testid="lesson-again">
                    Try six new questions
                  </a>
                </div>
              )}
              {missed.length > 0 && left.length === 0 && <p className="font-medium text-accent-700">You practiced {missed.length === 1 ? "it" : "all of them"}. Now try six new questions.</p>}
            </div>
            <ol className="divide-y divide-slate-200 border-t border-slate-200" data-testid="lesson-questions">
              {shown.results.map((r) => (
                <Question key={r.number} lesson={lesson} r={r} practice={open && !r.right && r.missed[0] ? practice(r.missed[0]) : null} practiced={r.missed.length > 0 && r.missed.every((s) => practiced.includes(s))} />
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-5">
          {shown.why && (
            <Card title="What you wrote">
              <div className="px-5 py-3 text-sm">
                <p className="text-slate-600">{shown.why.asked}</p>
                <p className="mt-1 whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere]">{shown.why.text}</p>
                <p className="mt-2 text-slate-600">Your teacher reads this. It isn’t scored.</p>
              </div>
            </Card>
          )}
          {tries.length > 1 && (
            <Card title="Your tries">
              <ul className="divide-y divide-slate-200 text-sm">
                {tries
                  .filter((t) => t.status === "handed_in")
                  .map((t) => (
                    <li key={t.attemptId} className="flex items-center justify-between px-5 py-2.5">
                      {t === shown ? <b>Try {t.number}, shown here</b> : (
                        <Link href={reportHref(lesson.id, t.attemptId)} className="font-medium text-brand-700 underline underline-offset-2">
                          Try {t.number}
                        </Link>
                      )}
                      <b className="text-slate-900">
                        {t.right} of {FINAL_COUNT}
                      </b>
                    </li>
                  ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {assignmentId && <ItemSteps here={{ kind: "lab", id: assignmentId }} />}
    </>
  );
}

const Mark = ({ right }: { right: boolean }) => (right ? <b className="text-accent-700">✓ Right</b> : <b className="text-red-800">✗ Missed</b>);

function Question({ lesson, r, practice, practiced }: { lesson: LessonEntry; r: AnswerResult; practice: string | null; practiced: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-64">
        <p className={`text-slate-900 ${r.right ? "" : "font-semibold"}`}>{skillName(lesson, r.skill)}</p>
        <p className="text-slate-600">
          <ChemText>{r.title}</ChemText>
        </p>
        {!r.right && r.gave && (
          <p className="mt-1 text-slate-700">
            You put <ChemText>{r.gave}</ChemText>. The answer is{" "}
            <b className="text-slate-900">
              <ChemText>{r.rightAnswer}</ChemText>
            </b>
            .
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <Mark right={r.right} />
        {practiced ? (
          <span className="font-medium text-accent-700">Practiced</span>
        ) : (
          practice && (
            <a href={practice} className={smallSecondaryButtonClass} aria-label={`Practice ${skillName(lesson, r.missed[0])}`}>
              Practice
            </a>
          )
        )}
      </div>
    </li>
  );
}

/* ---------- Their teacher ---------- */

async function ForTeacher({ lesson, placed, tries, studentId }: { lesson: LessonEntry; placed: Placed | null; tries: LessonTry[]; studentId: string }) {
  const supabase = await createClient({ showTestStudent: true });
  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", studentId).maybeSingle();
  const name = (profile?.display_name as string | undefined) ?? "Student";
  const a = placed?.lab_assignments ?? null;
  const back = a?.classes ? labActivityPath(a.classes.course_id, a.activity_id, a.class_id) : "/classes";
  const done = tries.filter((t) => t.status === "handed_in");
  const best = done.length ? Math.max(...done.map((t) => t.right)) : null;
  const minutes = tries.reduce((n, t) => n + t.minutes, 0);
  const latest = done.at(-1) ?? null;
  const written = done.filter((t) => t.why);
  const one = <T,>(f: (t: LessonTry) => T[]) => [...new Set(tries.flatMap(f))];
  const did = [
    ["Showed they knew it, and skipped ahead", one((t) => t.jumped)],
    ["Used “Show me” in", one((t) => t.shown)],
    ["Missed twice while practicing", one((t) => t.hard).map((s) => skillName(lesson, s))],
  ].filter(([, list]) => list.length > 0) as [string, string[]][];
  return (
    <>
      <PageTop>
        <Link href={back} className={backLinkClass} data-testid="report-back">
          &larr; {lesson.name} results
        </Link>
        <h1 className="mt-1 page-title">{name}</h1>
        <p className="mt-1 text-sm text-slate-600" data-testid="lesson-student-line">
          {[
            lesson.name,
            best === null ? "Not finished yet" : `best score ${best} of ${FINAL_COUNT}`,
            `${done.length} finished ${done.length === 1 ? "try" : "tries"}`,
            `about ${Math.max(1, minutes)} min in all`,
          ].join(" · ")}
        </p>
      </PageTop>
      {/* Three tries or more need the whole width. */}
      <div className={`mt-6 grid items-start gap-5 ${done.length < 3 ? "xl:grid-cols-[1.6fr_1fr]" : ""}`}>
        <Card title="The six questions" description={done.length > 1 ? "Every try, with new questions each time." : undefined}>
          {latest === null ? (
            <p className="px-5 py-4 text-sm text-slate-700">{name} hasn’t answered all six questions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="site-table w-full text-sm" data-testid="lesson-student-table">
                <thead>
                  <tr>
                    <th className="px-4 py-2 text-left">Skill</th>
                    {done.map((t) => (
                      <th key={t.attemptId} className="min-w-52 px-4 py-2 text-left">
                        Try {t.number}
                        <span className="block font-normal">{t.endedAt && <LocalTime value={t.endedAt} />}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {latest.results.map((q, k) => (
                    <tr key={q.number} className="align-top">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{skillName(lesson, q.skill)}</td>
                      {done.map((t) => {
                        const r = t.results[k];
                        return (
                          <td key={t.attemptId} className="px-4 py-2.5 text-slate-700">
                            <Mark right={r.right} />
                            <span className="block text-slate-600">
                              <ChemText>{r.title}</ChemText>
                            </span>
                            {!r.right && r.gave && (
                              <span className="block">
                                Put <ChemText>{r.gave}</ChemText>, not{" "}
                                <b>
                                  <ChemText>{r.rightAnswer}</ChemText>
                                </b>
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="px-4 py-2.5 font-bold text-slate-900">Total</td>
                    {done.map((t) => (
                      <td key={t.attemptId} className="px-4 py-2.5 font-bold text-slate-900">
                        {t.right} of {FINAL_COUNT}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="space-y-5">
          <Card title="In their own words" description="Not scored">
            {written.length === 0 ? (
              <p className="px-5 py-3 text-sm text-slate-700">Nothing written yet.</p>
            ) : (
              <ul className="divide-y divide-slate-200 text-sm">
                {written.map((t) => (
                  <li key={t.attemptId} className="px-5 py-3">
                    <p className="text-slate-600">{t.why!.asked}</p>
                    <p className="mt-1 whitespace-pre-wrap text-slate-900 [overflow-wrap:anywhere]">{t.why!.text}</p>
                    {t.why!.help && <p className="mt-1 text-slate-600">Looked at an example first.</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="On the way" description="Practice never changes the score">
            {did.length === 0 ? (
              <p className="px-5 py-3 text-sm text-slate-700">Nothing to point out.</p>
            ) : (
              <ul className="space-y-2 px-5 py-3 text-sm text-slate-700">
                {did.map(([what, list]) => (
                  <li key={what}>
                    <b className="text-slate-900">{what}:</b> {list.join(", ")}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
