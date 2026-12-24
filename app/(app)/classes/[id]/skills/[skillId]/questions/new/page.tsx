import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { QuestionEditor } from "@/app/ui/question-editor";
import { SharedSkillNote } from "@/app/ui/shared-skill-note";
import { requireClassTeacher } from "@/lib/class-access";
import { skillPlace } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { newQuestionPath, questionBackPath, skillPath } from "@/lib/paths";
import { skillPassages } from "@/lib/passages";
import { questionBackName } from "@/lib/question-back";
import { readBack, readKind, type QuestionBack } from "@/lib/question-types";
import { getObjective } from "@/lib/question-bank";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "New question",
};

export default function NewQuestionPage({ params, searchParams }: PageProps<"/classes/[id]/skills/[skillId]/questions/new">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, skillId }, search]) => (
          <NewQuestion courseId={id} skillId={skillId} passageId={typeof search.passage === "string" && isUuid(search.passage) ? search.passage : null}
            type={search.type} back={readBack(search.back)} after={typeof search.after === "string" ? search.after : ""} />
        ))}
      </Suspense>
    </main>
  );
}

async function NewQuestion({ courseId, skillId, passageId, type, back, after }: {
  courseId: string;
  skillId: string;
  passageId: string | null;
  type: unknown;
  back: QuestionBack | null;
  /** The question just added ("Add and write another"). */
  after: string;
}) {
  const { user, teacherId } = await requireClassTeacher(courseId, "edit");
  const supabase = await createClient();
  const [place, objective, passages, backName, course] = await Promise.all([
    skillPlace(teacherId, courseId, skillId),
    getObjective(teacherId, skillId),
    skillPassages(supabase, teacherId, skillId).catch(() => []),
    back ? questionBackName(back) : null,
    supabase.from("courses").select("answer_feedback").eq("id", courseId).maybeSingle(),
  ]);
  if (!place || !objective || objective.archived) notFound();
  if (place !== "here") redirect(newQuestionPath(place.home, skillId, { passage: passageId, type: readKind(type) }));
  // A practice or assessment that isn't theirs, or is gone: as if opened from the skill.
  const from = backName ? back : null;

  return (
    <>
      <PageTop>
        <Link href={from ? questionBackPath(courseId, from) : skillPath(courseId, objective.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
          &larr; {backName ?? objective.title}
        </Link>
        <h1 className="mt-1 page-title">New question</h1>
        {from && (
          <p className="mt-1 text-sm text-slate-600">
            Goes in <strong className="font-semibold text-slate-900">{objective.title}</strong>
          </p>
        )}
        {after && (
          <p role="status" className="mt-2 text-sm font-medium text-accent-800" data-testid="added-note">
            ✓ Added to {objective.title}. Write the next one.
          </p>
        )}
      </PageTop>
      <SharedSkillNote teacherId={teacherId} skillId={objective.id} courseId={courseId} />
      <Card className="mt-6 p-6">
        <QuestionEditor key={`${passageId ?? "none"} ${after}`} kind={readKind(type) ?? undefined} choose={type === "choose"} back={from} questionId={null} courseId={courseId} objectiveId={objective.id} objectives={[]}
          status={null}
          feedbackDefault={course.data?.answer_feedback === true}
          teacherId={user.id}
          passages={passages.filter((p) => !p.earlier).map((p) => ({ id: p.id, title: p.title }))}
          passageId={passageId}
        />
      </Card>
    </>
  );
}
