"use client";

import Link from "next/link";
import { useState } from "react";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { NOT_REACHED, reach } from "@/app/ui/reach";
import { useToast } from "@/app/ui/toast";
import { useTransition } from "@/app/ui/use-transition";
import type { PracticeQuestion } from "@/lib/library/practice-content";
import { confirmPicked, onePicked, swapPicked, type PickResult } from "@/lib/library-test-actions";
import type { PictureMap } from "@/lib/question-pictures";
import { saveTestItems } from "@/lib/test-actions";
import { questionsLabel, type BuilderItem } from "@/lib/test-rules";
import { Question } from "./practice-inside";

// The Questions tab of a draft with questions picked from the library, until
// the teacher says they look good (docs/library-design.md §8): each skill's,
// with their answers, to swap, change, or have more or fewer of. Then it's the
// ordinary tab. Every change is saved as it's made.

export type PickedGroup = {
  /** The library's test, and the skill's place in it. */
  testId: string;
  skill: number;
  title: string;
  /** Questions there are to pick from. */
  of: number;
  questions: { id: string; /** On the test: 1, 2, … */ no: number; editHref: string; question: PracticeQuestion; pictures: PictureMap }[];
};

export function PickedQuestions({ courseId, testId, className, items, groups, own }: { courseId: string; testId: string; className: string; items: BuilderItem[]; groups: PickedGroup[]; /** The teacher's own, already on it. */ own: number }) {
  const toast = useToast();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** The one that just came: highlighted until the next change. */
  const [fresh, setFresh] = useState<string | null>(null);
  const picked = groups.flatMap((g) => g.questions.map((q) => q.id));

  /** One change at a time. The buttons stay as they are meanwhile, so the keyboard keeps its place. */
  const change = (work: () => Promise<void>) => {
    if (busy) return;
    setError(null);
    setFresh(null);
    start(work);
  };
  // Lost on the way: it may have been saved. Asking again is safe.
  const putBack = (from: BuilderItem[]) => async () => {
    const r = await reach(saveTestItems(courseId, testId, items, from));
    return r?.error === NOT_REACHED ? reach(saveTestItems(courseId, testId, items, from)) : r;
  };
  const came = (r: PickResult) => {
    if (r.error) setError(r.error);
    if (r.id) setFresh(r.id);
    return r.id ?? null;
  };
  const swap = (id: string) =>
    change(async () => {
      const now = came(await reach(swapPicked(courseId, testId, id)));
      if (now) toast({ message: "Swapped for another question.", undo: putBack(items.map((i) => (i.kind === "question" && i.questionId === id ? { ...i, questionId: now, points: 1 } : i))) });
    });
  const more = (g: PickedGroup) => change(async () => void came(await reach(onePicked(courseId, testId, g.testId, g.skill, g.questions.length))));
  const fewer = (g: PickedGroup) =>
    change(async () => {
      const left = items.filter((i) => i.kind !== "question" || i.questionId !== g.questions.at(-1)!.id);
      const r = await reach(saveTestItems(courseId, testId, left, items));
      if (r?.error) setError(r.error);
      else toast({ message: "One question taken out.", undo: putBack(left) });
    });
  const good = () =>
    change(async () => {
      const r = await reach(confirmPicked(courseId, testId, picked));
      if (r.error) setError(r.error);
      else toast({ message: "Your test is ready to assign. You can still change anything in it." });
    });

  const bar = (at: "top" | "end") => (
    <div className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-amber-300 bg-amber-50 px-5 py-4" data-testid={`picked-bar-${at}`}>
      <p className="min-w-0 flex-1 basis-72 text-slate-900">
        {picked.length > 0 ? (
          <>
            <b>
              We picked {picked.length === 1 ? "this one" : `these ${picked.length}`} for {className}.
            </b>{" "}
            Read {picked.length === 1 ? "it and its answer" : "them and their answers"}. Swap any you don’t like.
          </>
        ) : (
          <>
            <b>None of the questions we picked are left.</b> Press + on a skill to get one, or carry on with your own questions.
          </>
        )}
      </p>
      <button type="button" className={primaryButtonClass} onClick={good} aria-disabled={busy} data-testid="picked-good">
        {picked.length > 0 ? "The questions look good" : "Carry on without them"}
      </button>
    </div>
  );
  const problem = error && (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  return (
    <div className="space-y-5" aria-busy={busy} data-testid="picked-questions">
      {bar("top")}
      {problem}
      {own > 0 && (
        <section aria-label="Your questions" className="panel flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-4">
          <h2 className="text-lg font-bold text-navy">Your questions</h2>
          <p className="text-sm text-slate-600">{questionsLabel(own)} you already had, not changed. You can edit them after this step.</p>
        </section>
      )}
      {groups.map((g) => {
        const all = g.questions.length >= g.of;
        return (
          <section key={`${g.testId}/${g.skill}`} aria-label={g.title} className="panel" data-testid="picked-skill">
            <div className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
              <h2 className="text-lg font-bold">{g.title}</h2>
              <div className="flex items-center gap-2" role="group" aria-label={`How many: ${g.title}`}>
                <button type="button" className={smallSecondaryButtonClass} onClick={() => fewer(g)} disabled={g.questions.length === 0} aria-disabled={busy} aria-label={`One fewer: ${g.title}`}>
                  −
                </button>
                <b className="min-w-5 text-center tabular-nums" data-testid="picked-count">
                  {g.questions.length}
                </b>
                <button type="button" className={smallSecondaryButtonClass} onClick={() => more(g)} disabled={all} aria-disabled={busy} aria-label={`One more: ${g.title}`}>
                  +
                </button>
                <span className="text-sm text-slate-600">of {g.of}</span>
              </div>
            </div>
            {g.questions.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-600">No questions on this skill.</p>
            ) : (
              <ol className="divide-y divide-slate-300">
                {g.questions.map((q, i) => (
                  // By place, not question: a swap leaves the button that was pressed where it is.
                  <li key={i} className={`flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4 ${fresh === q.id ? "bg-accent-50" : ""}`} data-testid="picked-question">
                    <span className="min-w-6 shrink-0 font-semibold text-slate-600 tabular-nums">{q.no}</span>
                    <div className="min-w-0 flex-1 basis-64 text-sm">
                      <Question key={q.id} q={q.question} pictures={q.pictures} noteIs="Explanation" />
                    </div>
                    <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
                      <button type="button" className={smallSecondaryButtonClass} onClick={() => swap(q.id)} disabled={all} title={all ? "Every question on this skill is on the test already" : undefined} aria-disabled={busy} aria-label={`Swap question ${q.no}`}>
                        Swap
                      </button>
                      <Link href={q.editHref} aria-label={`Edit question ${q.no}`} className={smallSecondaryButtonClass}>
                        Edit
                      </Link>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
      {problem}
      {bar("end")}
    </div>
  );
}
