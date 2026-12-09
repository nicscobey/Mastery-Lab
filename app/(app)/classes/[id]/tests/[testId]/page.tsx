import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { TestQuestions, TestSettingsForm } from "@/app/ui/test-builder";
import { KindTag } from "@/app/ui/units-board";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPath, classUnitsPath } from "@/lib/paths";
import { publishTest, removeTest, setTestArchived, unpublishTest } from "@/lib/test-actions";
import { kindLabel, pointsLabel, questionCount, questionsLabel, totalPoints } from "@/lib/test-rules";
import { getTestBuilder } from "@/lib/tests";

export const metadata: Metadata = {
  title: "Test",
};

// A test in its class (docs/redesign-phase-8-plan.md, 8a): settings, its
// questions and Add questions, the periods it's assigned to, and Publish.
export default function TestPage({ params }: PageProps<"/classes/[id]/tests/[testId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId }) => (
          <TestBuilderPage courseId={id} testId={testId} />
        ))}
      </Suspense>
    </main>
  );
}

async function TestBuilderPage({ courseId, testId }: { courseId: string; testId: string }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  const builder = await getTestBuilder(content, testId);
  if (!builder) notFound();
  const { test, placed, items, started } = builder;
  const unit = content.units.find((u) => u.id === placed.unitId);
  const assigned = placed.assignments.filter((a) => !a.archived);
  const everAssigned = placed.assignments.length > 0;
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const name = kindLabel(test.kind).toLowerCase();

  return (
    <>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
        <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
          {content.course.name}
        </Link>
        <span aria-hidden>/</span>
        <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
          {unit?.title ?? "No unit"}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-slate-900">{test.title}</span>
      </nav>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <KindTag kind="test" testKind={test.kind} />
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{test.title}</h1>
            {test.archived ? (
              <StatusBadge tone="slate">Archived</StatusBadge>
            ) : test.status === "draft" ? (
              <StatusBadge tone="slate">Draft</StatusBadge>
            ) : (
              <StatusBadge tone="accent">Published</StatusBadge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {[unit?.title ?? "No unit", `${test.timeLimitMinutes} min`, questionsLabel(questionCount(items)), pointsLabel(totalPoints(items))].join(
              " · ",
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!test.archived && test.status === "draft" && (
            <ActionButton action={publishTest.bind(null, courseId, test.id)} label="Publish" pendingLabel="Publishing…" tone="primary" />
          )}
          {!test.archived && test.status === "published" && !everAssigned && (
            <ActionButton action={unpublishTest.bind(null, courseId, test.id)} label="Back to draft" pendingLabel="Saving…" />
          )}
          {test.archived ? null : everAssigned ? (
            <ActionButton
              action={setTestArchived.bind(null, courseId, test.id, true)}
              label="Archive"
              pendingLabel="Archiving…"
              confirmMessage={`Archive ${test.title}? Students stop seeing it; their work stays in Grades.`}
            />
          ) : (
            <ActionButton
              action={removeTest.bind(null, courseId, test.id)}
              label="Remove from class"
              pendingLabel="Removing…"
              tone="danger"
              confirmMessage={`Remove ${test.title} from this class? It was never assigned, so nothing is lost. Questions saved to a skill stay in that skill.`}
            />
          )}
        </div>
      </div>

      {test.archived && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          <span>This {name} is archived. Students don&rsquo;t see it; their work stays in Grades.</span>
          <ActionButton
            action={setTestArchived.bind(null, courseId, test.id, false)}
            label="Unarchive"
            pendingLabel="Unarchiving…"
            tone="primary"
          />
        </div>
      )}

      <div className="mt-8 space-y-6">
        <Card title="Periods" description="Each period has its own dates and settings.">
          {assigned.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">
              {test.status === "draft" ? `Not assigned yet. Publish the ${name} to assign it to periods.` : "Not assigned yet."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="test-periods">
              {assigned.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <span className="font-medium text-slate-900">{labelFor.get(a.periodId) ?? "A period"}</span>
                  <span className="text-slate-600">
                    Opens <LocalTime value={a.opensAt} /> · closes <LocalTime value={a.closesAt} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Settings">
          <div className="px-5 py-4">
            <TestSettingsForm courseId={courseId} test={test} locked={started} />
          </div>
        </Card>

        <TestQuestions
          courseId={courseId}
          testId={test.id}
          ownSkillId={test.ownSkillId}
          items={items}
          questions={builder.questions}
          skills={builder.skills}
          units={content.units.map((u) => ({ id: u.id, title: u.title }))}
          heldHere={builder.heldHere}
          locked={started || test.archived}
        />
      </div>
    </>
  );
}
