import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PlusIcon } from "@/app/ui/icons";
import { PoolStatus } from "@/app/ui/pool-status";
import { StatusBadge } from "@/app/ui/student-class-list";
import { requireTeacher } from "@/lib/auth";
import {
  MIN_ACTIVE_QUESTIONS,
  getObjective,
  type BankQuestion,
  type ObjectiveDetail,
  type QuestionStatus,
} from "@/lib/question-bank";
import { questionAction, setObjectiveArchived } from "@/lib/question-bank-actions";

export const metadata: Metadata = {
  title: "Objective",
};

const sections: { status: QuestionStatus; title: string; empty: string }[] = [
  { status: "active", title: "Active", empty: "No active questions. Students only get active questions." },
  { status: "draft", title: "Drafts", empty: "No drafts." },
  { status: "archived", title: "Archived", empty: "No archived questions." },
];

export default function ObjectivePage({ params }: PageProps<"/question-bank/[objectiveId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/question-bank" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Question Bank
      </Link>
      <Suspense fallback={<div className="mt-4 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ objectiveId }) => (
          <Objective objectiveId={objectiveId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Objective({ objectiveId }: { objectiveId: string }) {
  const user = await requireTeacher();
  const objective = await getObjective(user.id, objectiveId);
  if (!objective) notFound();
  const needed = Math.max(0, MIN_ACTIVE_QUESTIONS - objective.counts.active);

  return (
    <>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {objective.code && <p className="font-mono text-sm text-slate-500">{objective.code}</p>}
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{objective.title}</h1>
          {objective.description && (
            <p className="mt-2 max-w-2xl whitespace-pre-wrap text-slate-600">{objective.description}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <PoolStatus active={objective.counts.active} archived={objective.archived} />
            {!objective.archived && needed > 0 && (
              <span>
                Add {needed} more active {needed === 1 ? "question" : "questions"} to use this objective
                in a review.
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!objective.archived && (
            <Link href={`/question-bank/${objective.id}/questions/new`} className={primaryButtonClass}>
              <PlusIcon className="size-4" />
              Add question
            </Link>
          )}
          <Link href={`/question-bank/${objective.id}/edit`} className={secondaryButtonClass}>
            Edit
          </Link>
        </div>
      </div>

      {objective.archived ? (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This objective is archived. Unarchive it to add or change questions.</span>
          <ActionButton
            action={setObjectiveArchived.bind(null, objective.id, false)}
            label="Unarchive"
            pendingLabel="Unarchiving…"
            tone="primary"
          />
        </div>
      ) : null}

      <div className="mt-8 space-y-8">
        {sections.map((section) => {
          const questions = objective.questions.filter((q) => q.status === section.status);
          if (section.status !== "active" && questions.length === 0) return null;
          return (
            <section key={section.status} aria-labelledby={`section-${section.status}`}>
              <h2 id={`section-${section.status}`} className="text-base font-semibold text-slate-900">
                {section.title} <span className="font-normal text-slate-500">({questions.length})</span>
              </h2>
              {questions.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">{section.empty}</p>
              ) : (
                <ol className="mt-3 space-y-3">
                  {questions.map((q) => (
                    <QuestionCard key={q.id} question={q} objective={objective} />
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>

      {!objective.archived && (
        <div className="mt-10 border-t border-slate-200 pt-6">
          <ActionButton
            action={setObjectiveArchived.bind(null, objective.id, true)}
            label="Archive objective"
            pendingLabel="Archiving…"
            confirmMessage="Archive this objective? It can't be added to reviews while archived. You can unarchive it later."
            tone="danger"
          />
        </div>
      )}
    </>
  );
}

function QuestionCard({ question: q, objective }: { question: BankQuestion; objective: ObjectiveDetail }) {
  const act = (op: Parameters<typeof questionAction>[0]) =>
    questionAction.bind(null, op, q.id, objective.id);
  const editable = !q.issued && !objective.archived;

  return (
    <li id={`q-${q.id}`} className="scroll-mt-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          {q.status === "draft" && <StatusBadge tone="amber">Draft</StatusBadge>}
          {q.status === "archived" && <StatusBadge tone="slate">Archived</StatusBadge>}
          {q.issued && <StatusBadge tone="slate">Seen by students</StatusBadge>}
          {q.revisedFromId && <StatusBadge tone="slate">Revised copy</StatusBadge>}
          {!q.shuffleChoices && <StatusBadge tone="slate">Fixed order</StatusBadge>}
        </div>
        <p className="mt-2 whitespace-pre-wrap text-slate-900">{q.prompt}</p>
        <ul className="mt-3 space-y-1.5">
          {q.choices.map((c) => {
            const correct = c.id === q.correctChoiceId;
            return (
              <li
                key={c.id}
                className={`flex gap-2 rounded-md px-3 py-1.5 text-sm ${
                  correct ? "bg-emerald-50 text-emerald-900" : "text-slate-700"
                }`}
              >
                <span className="w-4 shrink-0 font-medium text-slate-500">
                  {"ABCDEF"[c.position - 1]}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap">{c.body}</span>
                {correct && <span className="shrink-0 font-medium text-emerald-700">Correct</span>}
              </li>
            );
          })}
        </ul>
        {q.explanation && (
          <p className="mt-3 border-l-2 border-slate-200 pl-3 text-sm whitespace-pre-wrap text-slate-600">
            {q.explanation}
          </p>
        )}

        {!objective.archived && (
          <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-3">
            {editable && (
              <Link
                href={`/question-bank/${objective.id}/questions/${q.id}/edit`}
                className="rounded-md px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Edit
              </Link>
            )}
            {q.status === "draft" && (
              <ActionButton action={act("activate")} label="Activate" pendingLabel="Activating…" tone="primary" />
            )}
            {q.status === "archived" && (
              <ActionButton action={act("reactivate")} label="Reactivate" pendingLabel="Reactivating…" tone="primary" />
            )}
            <ActionButton
              action={act("duplicate")}
              label={q.issued ? "Duplicate to revise" : "Duplicate"}
              pendingLabel="Duplicating…"
            />
            {q.status !== "archived" && (
              <ActionButton action={act("archive")} label="Archive" pendingLabel="Archiving…" />
            )}
            {!q.issued && !q.hasRevisions && (
              <ActionButton
                action={act("delete")}
                label="Delete"
                pendingLabel="Deleting…"
                confirmMessage="Delete this question permanently?"
                tone="danger"
              />
            )}
          </div>
        )}
      </Card>
    </li>
  );
}
