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
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent, homeClassOfSkill } from "@/lib/class-content";
import { questionBackPath, questionEditPath, skillPath } from "@/lib/paths";
import { isOwnSkill, questionBackName } from "@/lib/question-back";
import { readBack, type QuestionBack } from "@/lib/question-types";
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
          <EditQuestion courseId={id} skillId={skillId} questionId={questionId} picturesFailed={search.pictures === "failed"} back={readBack(search.back)} />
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
  back: asked,
}: {
  courseId: string;
  skillId: string;
  questionId: string;
  picturesFailed: boolean;
  back: QuestionBack | null;
}) {
  const { user, teacherId } = await requireClassTeacher(courseId, "edit");
  const supabase = await createClient();
  const [question, content, pictures, passages, backName] = await Promise.all([
    getQuestion(teacherId, questionId),
    getClassContent(teacherId, courseId),
    editorPictures(supabase, questionId),
    skillPassages(supabase, teacherId, skillId).catch(() => []),
    asked ? questionBackName(asked) : null,
  ]);
  const from = backName ? asked : null;
  if (!question || !content || question.objectiveId !== skillId) notFound();
  // The skill is in this class (its home, or shared here); otherwise its home class.
  // A question kept only in an assessment has a skill of its own, not on the class's list: edited from there.
  const test = from?.kind === "test" ? content.tests.find((t) => t.testId === from.id) : undefined;
  const own = test ? await isOwnSkill(supabase, test.testId, skillId) : false;
  const skill = own ? { title: test!.title, archived: false } : content.skills.find((s) => s.id === skillId);
  if (!skill) {
    const home = await homeClassOfSkill(skillId);
    if (!home) notFound();
    redirect(questionEditPath(home, skillId, questionId));
  }

  const back = (
    <Link href={from ? questionBackPath(courseId, from) : skillPath(courseId, skillId)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
      &larr; {backName ?? skill.title}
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
  const skills = own ? [] : content.skills
    .filter((s) => !s.archived)
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((s) => ({ id: s.id, label: s.code ? `${s.code} · ${s.title}` : s.title }));

  return (
    <>
      <PageTop>
        {back}
        <h1 className="mt-1 page-title">Edit question</h1>
      </PageTop>
      {!own && <SharedSkillNote teacherId={teacherId} skillId={skillId} courseId={courseId} />}
      <Card className="mt-6 p-6">
        <QuestionEditor
          questionId={question.id}
          back={from}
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
            feedback: question.feedback,
            spec: question.spec,
          }}
        />
      </Card>
    </>
  );
}
