"use client";

import { useState } from "react";
import type { GradeWords } from "@/app/ui/my-grades";
import { gradeText } from "@/lib/class-grade";
import { termName } from "@/lib/semesters";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { allItems, canCount, firstGoal, goalsFor, groupOf, missingAtMost, need, pointsAt, stillToCome } from "@/lib/what-if";

/**
 * "What if?": a grade to finish with, and what that takes on everything still
 * to come. "Try other scores" and "Put these in the list" open pretend scores
 * in the list below.
 */
export function GradeWhatIf({ g, w, trying, start }: { g: StudentClassGrade; w: GradeWords; trying: boolean; start: (fill?: Record<string, string>) => void }) {
  const goals = goalsFor(g.setup.letters);
  const [from, setFrom] = useState(() => firstGoal(g, goals)?.from);
  const goal = goals.find((x) => x.from === from) ?? goals[0];
  if (!goal) return null;

  const later = stillToCome(g).sort((a, b) => Date.parse(a.dueAt ?? a.opensAt) - Date.parse(b.dueAt ?? b.opensAt));
  const missing = missingAtMost(g);
  const alone = need(g, goal);
  const withMissing = missing.items.length > 0 ? need(g, goal, missing.instead) : null;
  const reachable = alone?.percent !== undefined;
  const plan = reachable ? alone : withMissing?.percent !== undefined ? withMissing : null;
  const useMissing = !reachable && plan !== null;
  const helps = withMissing?.percent !== undefined && (!reachable || alone.percent! - withMissing.percent > 1);
  const what = missing.items.length === 1 ? missing.items[0].title : `the ${missing.items.length} missing items`;
  const span = g.term === null ? "in this class" : g.term === 20 ? "this year" : `in ${termName(g.term)}`;
  const waiting = allItems(g).filter((i) => groupOf(i) === "waiting").length;
  const uncounted = allItems(g).some((i) => groupOf(i) === "later" && !canCount(g, i));
  const fill = () =>
    start(
      Object.fromEntries([
        ...(useMissing ? missing.items.map((i) => [i.activityId, String(pointsAt(i, missing.instead.get(i.activityId)!))]) : []),
        ...later.map((i) => [i.activityId, String(pointsAt(i, plan!.percent!))]),
      ]),
    );
  const strong = "text-navy";
  return (
    <section aria-labelledby="what-if" className="order-3 panel min-w-0 overflow-hidden print:hidden" data-testid="what-if">
      <h2 id="what-if" className="bar px-4 py-2 text-lg font-bold">
        What if?
      </h2>
      <div className="px-4 py-4 text-sm">
        {alone === null ? (
          <p className="text-slate-900">{uncounted ? `What’s still to come ${span} doesn’t count toward the grade yet.` : `Nothing is still to come ${span} yet.`} {w.observed ? "Try" : "You can still try"} other scores on the work that’s here.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label htmlFor="grade-goal" className="font-semibold text-slate-900">
                {w.observed ? `For ${w.you} to finish with` : "I want to finish with"}
              </label>
              <select id="grade-goal" className="box-input px-2 font-semibold" value={goal.from} onChange={(e) => setFrom(Number(e.target.value))}>
                {goals.map((x) => (
                  <option key={x.from} value={x.from}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
            <div aria-live="polite" data-testid="what-it-takes">
              <p className="mt-3 text-base text-slate-900">
                {alone.percent === undefined ? (
                  <>
                    100% on everything still to come would reach <strong className={strong}>{gradeText(alone.best)}</strong>, short of {goal.name}.
                  </>
                ) : alone.percent === 0 ? (
                  <>
                    {w.You} would have {goal.name} whatever happens on the work still to come.
                  </>
                ) : (
                  <>
                    {w.You} would need about <strong className={strong}>{alone.percent}%</strong> on everything still to come {span}.
                  </>
                )}
              </p>
              {helps && (
                <p className="mt-1 text-slate-900">
                  {reachable ? `With ${what} handed in too, that drops to about ` : withMissing!.percent === 0 ? `It works if ${what} ${missing.items.length === 1 ? "is" : "are"} handed in, whatever happens on the rest` : `It works if ${what} ${missing.items.length === 1 ? "is" : "are"} handed in too: then it takes about `}
                  {(reachable || withMissing!.percent !== 0) && <strong className={strong}>{withMissing!.percent}%</strong>}.
                </p>
              )}
            </div>
            {plan !== null && plan.percent! > 0 && (
              <>
                <p className="mt-3 font-semibold text-slate-900">At {plan.percent}%, that’s:</p>
                <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
                  {later.slice(0, SHOWN).map((i) => (
                    <li key={i.activityId} className="flex justify-between gap-3 border-b border-slate-200 py-1.5">
                      <span className="min-w-0 text-slate-700 [overflow-wrap:anywhere]">{i.title}</span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {pointsAt(i, plan.percent!)} of {i.points}
                      </span>
                    </li>
                  ))}
                </ul>
                {later.length > SHOWN && <p className="mt-1.5 text-slate-600">And {later.length - SHOWN} more in the list below.</p>}
              </>
            )}
          </>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!trying && (
            <button type="button" className="btn btn-plain" onClick={() => start()}>
              Try other scores
            </button>
          )}
          {plan !== null && plan.percent! > 0 && (
            <button type="button" className="btn btn-plain" onClick={fill}>
              Put these in the list
            </button>
          )}
        </div>
        <p className="mt-3 text-slate-600">
          Counts the work the teacher has added so far. More work can change it.
          {waiting > 0 && ` ${waiting === 1 ? "1 item waiting for a score isn’t" : `${waiting} items waiting for a score aren’t`} counted here.`}
        </p>
      </div>
    </section>
  );
}

const SHOWN = 8;
