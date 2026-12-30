import Link from "next/link";
import { Card } from "@/app/ui/card";
import { ExcusedNote, LateClosedNote } from "@/app/ui/excused-note";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { FreshOnReturn } from "@/app/ui/fresh-on-return";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { LocalTime } from "@/app/ui/local-time";
import { PageTop } from "@/app/ui/page-top";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import type { LabAttemptRow } from "@/lib/labs/attempts";
import { labRunHref, reportHref } from "@/lib/labs/registry";
import type { LessonEntry } from "@/lib/lessons/catalog";
import { sixText } from "@/lib/lessons/progress";
import type { LinkedResource } from "@/lib/resources-data";
import type { EndedClass } from "@/lib/student-pages-data";

// A student's page for a lesson their teacher assigned: what it is, Start or
// Keep going, how it counts, and their tries. The lesson opens full screen.

export type AssignedLesson = {
  id: string;
  graded: boolean;
  completion: boolean;
  points: number | null;
  dueAt: string | null;
  status: string;
  excused: boolean;
  lateClosed: boolean;
  ended: EndedClass | null;
  resources: LinkedResource[];
};

const STEPS = [
  ["Learn it", "It shows you how, then does a few with you. Mistakes here never cost you points."],
  ["Try it", "You make your notes on paper, then try some alone. “Show me” is there if you’re stuck."],
  ["Show it", "Six questions at the end. You can use your notes. Answer all six to finish."],
];

export const pointsWord = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;

/** How it counts, in the student's words. */
function countsText(a: AssignedLesson): string {
  if (!a.graded) return "This is extra practice, so it doesn’t count for a grade. Your teacher can see how you did.";
  const all = a.points === null ? "full points" : `all ${pointsWord(a.points)}`;
  if (a.completion) return `Finish by the due date to earn ${all}. How you do on the six questions doesn’t change that.`;
  return `The six questions at the end are your score${a.points === null ? "" : `, out of ${pointsWord(a.points)}`}. You can try them again with new questions, and your best score by the due date counts. Mistakes in practice never do.`;
}

export function LessonStart({ me, lesson, assignment: a, attempts }: { /** Whose page this is. */ me: string; lesson: LessonEntry; assignment: AssignedLesson; attempts: LabAttemptRow[] }) {
  const going = attempts.find((x) => x.status === "in_progress");
  const done = attempts.filter((x) => x.status === "handed_in").sort((x, y) => y.startedAt.localeCompare(x.startedAt));
  const best = Math.max(...done.map((x) => x.score ?? -1));
  const run = labRunHref(lesson.id, "guided", { assignment: a.id, me });
  const again = labRunHref(lesson.id, "guided", { assignment: a.id, me, startNew: true });
  return (
    <>
      <FreshOnReturn />
      <PageTop>
        <UnitBackLink here={{ kind: "lab", id: a.id }} />
        <h1 className="mt-1 page-title">{lesson.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Lesson · about {lesson.minutes} min
          {a.dueAt && (
            <>
              {" "}
              · due <LocalTime value={a.dueAt} />
            </>
          )}
        </p>
        <LinkedResourceLine kind="lab" resources={a.resources} className="mt-1" />
      </PageTop>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5 lg:col-start-2 lg:row-start-1">
          {a.excused ? (
            <ExcusedNote what="lesson" />
          ) : a.lateClosed ? (
            <LateClosedNote what="do this lesson" ended={a.ended} />
          ) : (
            <Card title={going ? "Keep going" : done.length > 0 ? "You finished this lesson" : "Start the lesson"}>
              <div className="space-y-3 px-5 py-4 text-sm text-slate-700" data-testid="lesson-start-panel">
                {going ? (
                  <>
                    <p>
                      You’re on <b className="text-slate-900">{going.progress.label}</b>. Your work is saved.
                    </p>
                    <a href={run} className={primaryButtonClass} data-testid="lesson-resume">
                      Pick up where you left off
                    </a>
                  </>
                ) : done.length > 0 ? (
                  <>
                    {best >= 0 && (
                      <p>
                        Your best is <b className="text-slate-900">{sixText(best)}</b> questions right.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Link href={reportHref(lesson.id, done[0].id)} className={primaryButtonClass}>
                        See how you did
                      </Link>
                      <a href={again} className={secondaryButtonClass} data-testid="lesson-again">
                        Try six new questions
                      </a>
                    </div>
                    <p>
                      <a href={`${again}&from=start`} className="font-medium text-brand-700 underline underline-offset-2" data-testid="lesson-from-start">
                        Do the whole lesson again
                      </a>
                    </p>
                  </>
                ) : (
                  <>
                    {a.status === "missing" && <p className="font-semibold text-amber-800">This is past due. You can still do it; your teacher will see it was late.</p>}
                    <p>You can stop any time, on any device. It opens where you left off. Have paper and something to write with.</p>
                    <a href={run} className={primaryButtonClass} data-testid="lesson-start">
                      Start
                    </a>
                  </>
                )}
              </div>
            </Card>
          )}
          {!a.excused && (
            <Card title="Your grade">
              <p className="px-5 py-3 text-sm text-slate-700" data-testid="lesson-counts">
                {countsText(a)}
              </p>
            </Card>
          )}
        </div>
        <div className="space-y-5 lg:col-start-1 lg:row-start-1">
          <Card title="How it works">
            <ol className="space-y-3 px-5 py-4 text-sm text-slate-700">
              {STEPS.map(([title, text], k) => (
                <li key={title} className="flex gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-navy font-bold text-white" aria-hidden="true">
                    {k + 1}
                  </span>
                  <span>
                    <b className="block text-slate-900">{title}</b>
                    {text}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          <Card title="By the end, you’ll be able to">
            <ul className="list-disc space-y-1.5 py-3 pr-5 pl-9 text-sm text-slate-700">
              {lesson.lesson.goals.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </Card>
          {done.length > 0 && <LessonTries lessonId={lesson.id} done={done} />}
        </div>
      </div>
      <ItemSteps here={{ kind: "lab", id: a.id }} />
    </>
  );
}

export function LessonTries({ lessonId, done }: { lessonId: string; done: LabAttemptRow[] }) {
  return (
    <Card title="Your tries">
      <ul className="divide-y divide-slate-200" data-testid="lesson-tries">
        {done.map((t, k) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span className="text-slate-700">
              <b className="text-slate-900">Try {done.length - k}</b> · {t.endedAt && <LocalTime value={t.endedAt} />}
            </span>
            <span className="flex items-center gap-4">
              <b className="text-slate-900">{t.score === null ? "Finished" : sixText(t.score)}</b>
              <Link href={reportHref(lessonId, t.id)} className="font-semibold text-brand-700 underline underline-offset-2">
                See it
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
