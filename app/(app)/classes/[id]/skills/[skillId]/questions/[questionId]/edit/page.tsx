import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import { specFromKey } from "@/lib/blanks-answer";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { QuestionEditor } from "@/app/ui/question-editor";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireTeacher } from "@/lib/auth";
import { getClassContent, homeClassOfSkill } from "@/lib/class-content";
import { questionEditPath, skillPath } from "@/lib/paths";
import { getQuestion } from "@/lib/question-bank";
import { questionAction } from "@/lib/question-bank-actions";
import { skillPassages } from "@/lib/passages";
import { editorPictures } from "@/lib/question-pictures-data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Edit question",
};

export default function EditQuestionPage({ params, searchParams }: PageProps<"/classes/[id]/skills/[skillId]/questions/[questionId]/edit">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, skillId, questionId }, search]) => (
          <EditQuestion courseId={id} skillId={skillId} questionId={questionId} picturesFailed={search.pictures === "failed"} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditQuestion({
  courseId,
  skillId,
  questionId,
  picturesFailed,
}: {
  courseId: string;
  skillId: string;
  questionId: string;
  picturesFailed: boolean;
}) {
  const user = await requireTeacher();
  const supabase = await createClient();
  const [question, content, pictures, passages] = await Promise.all([
    getQuestion(user.id, questionId),
    getClassContent(user.id, courseId),
    editorPictures(supabase, questionId),
    skillPassages(supabase, user.id, skillId).catch(() => []),
  ]);
  if (!question || !content || question.objectiveId !== skillId) notFound();
  // The skill is in this class (its home, or shared here); otherwise its home class.
  const skill = content.skills.find((s) => s.id === skillId);
  if (!skill) {
    const home = await homeClassOfSkill(user.id, skillId);
    if (!home) notFound();
    redirect(questionEditPath(home, skillId, questionId));
  }

  const back = (
    <Link href={skillPath(courseId, skillId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
      &larr; {skill.title}
    </Link>
  );

  if (question.issued || skill.archived) {
    return (
      <>
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">Edit question</h1>
        </PageTop>
        <Card className="mt-6 space-y-4 p-6">
          <p className="text-slate-600">
            {skill.archived
              ? "This skill is archived. Unarchive it to edit its questions."
              : "Students have already seen this question, so it can't be changed: their answers stay tied to the exact wording they saw. Duplicate it, edit the copy, then archive this one."}
          </p>
          {!skill.archived && (
            <ActionButton
              action={questionAction.bind(null, "duplicate", question.id, skillId, courseId)}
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
  // A question moves only to another skill in this class (phase 3 plan, decision 4).
  const skills = content.skills
    .filter((s) => !s.archived)
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((s) => ({ id: s.id, label: s.code ? `${s.code} · ${s.title}` : s.title }));

  return (
    <>
      <PageTop>
        {back}
        <h1 className="mt-1 page-title">Edit question</h1>
      </PageTop>
      <SharedSkillNote teacherId={user.id} skillId={skillId} courseId={courseId} />
      <Card className="mt-6 p-6">
        <QuestionEditor
          questionId={question.id}
          courseId={courseId}
          objectiveId={skillId}
          objectives={skills}
          status={question.status}
          teacherId={user.id}
          initialPictures={pictures}
          picturesFailed={picturesFailed}
          passages={passages.filter((p) => !p.earlier || p.id === question.passageId).map((p) => ({ id: p.id, title: p.title }))}
          passageId={question.passageId}
          initial={{
            prompt: question.prompt,
            promptHtml: question.promptHtml,
            choices: question.choices.map((c) => c.body),
            choicesHtml: question.choices.map((c) => c.body_html ?? null),
            explanationHtml: question.explanationHtml,
            correctIndex: correctIndex >= 0 ? correctIndex + 1 : null,
            explanation: question.explanation ?? "",
            shuffleChoices: question.shuffleChoices,
            answerType: question.answerType,
            number: question.number,
            correctSet: question.choices.flatMap((c, i) => (question.correctChoiceIds.includes(c.id) ? [i + 1] : [])),
            blanks: question.blanks.map(specFromKey),
            partPoints: question.partPoints,
          }}
        />
      </Card>
    </>
  );
}
