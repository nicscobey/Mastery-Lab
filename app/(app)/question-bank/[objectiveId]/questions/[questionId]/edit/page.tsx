import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { QuestionEditor } from "@/app/ui/question-editor";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { getObjectives, getQuestion } from "@/lib/question-bank";
import { questionAction } from "@/lib/question-bank-actions";

export const metadata: Metadata = {
  title: "Edit question",
};

export default function EditQuestionPage({
  params,
}: PageProps<"/question-bank/[objectiveId]/questions/[questionId]/edit">) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ objectiveId, questionId }) => (
          <EditQuestion objectiveId={objectiveId} questionId={questionId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditQuestion({ objectiveId, questionId }: { objectiveId: string; questionId: string }) {
  const user = await requireTeacher();
  const [question, objectives] = await Promise.all([
    getQuestion(user.id, questionId),
    getObjectives(user.id),
  ]);
  const objective = objectives.find((o) => o.id === objectiveId);
  if (!question || !objective || question.objectiveId !== objectiveId) notFound();

  const back = (
    <Link href={`/question-bank/${objectiveId}`} className="text-sm font-medium text-slate-600 hover:text-slate-900">
      &larr; {objective.title}
    </Link>
  );

  if (question.issued || objective.archived) {
    return (
      <>
        {back}
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">Edit question</h1>
        <Card className="mt-6 space-y-4 p-6">
          <p className="text-slate-600">
            {objective.archived
              ? "This objective is archived. Unarchive it to edit its questions."
              : "Students have already seen this question, so it can't be changed: their answers stay tied to the exact wording they saw. Duplicate it, edit the copy, then archive this one."}
          </p>
          {!objective.archived && (
            <ActionButton
              action={questionAction.bind(null, "duplicate", question.id, objectiveId)}
              label="Duplicate to revise"
              pendingLabel="Duplicating…"
              tone="primary"
            />
          )}
        </Card>
      </>
    );
  }

  const correctIndex = question.choices.findIndex((c) => c.id === question.correctChoiceId);

  return (
    <>
      {back}
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">Edit question</h1>
      <SharedSkillNote teacherId={user.id} skillId={objectiveId} />
      <Card className="mt-6 p-6">
        <QuestionEditor
          questionId={question.id}
          objectiveId={objectiveId}
          objectives={objectives
            .filter((o) => !o.archived)
            .map((o) => ({ id: o.id, label: o.code ? `${o.code} · ${o.title}` : o.title }))}
          status={question.status}
          initial={{
            prompt: question.prompt,
            choices: question.choices.map((c) => c.body),
            correctIndex: correctIndex >= 0 ? correctIndex + 1 : null,
            explanation: question.explanation ?? "",
            shuffleChoices: question.shuffleChoices,
          }}
        />
      </Card>
    </>
  );
}
