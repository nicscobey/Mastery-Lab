import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { PlusIcon } from "@/app/ui/icons";
import { QuestionRow, type QuestionStats } from "@/app/ui/question-row";
import { SkillClassForm } from "@/app/ui/skill-sharing";
import { StatusBadge } from "@/app/ui/student-class-list";
import { AddQuestionButton } from "@/app/ui/question-types";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent, getClassSkill, type ClassContent, type ClassSkillDetail } from "@/lib/class-content";
import { proficientLabel, readiness, sharedEditNote, sharedWithLabel, shortPeriod } from "@/lib/class-units";
import {
  classPath,
  classUnitsPath,
  newPassagePath,
  newQuestionPath,
  passageEditPath,
  practicePath,
  skillEditPath,
  skillImportPath,
  skillPath,
} from "@/lib/paths";
import { skillPassages, type BankPassage } from "@/lib/passages";
import { isGraded } from "@/lib/graded-answers";
import { MIN_ACTIVE_QUESTIONS, getObjective, type ObjectiveDetail, type QuestionStatus } from "@/lib/question-bank";
import { undescribedCount } from "@/lib/question-pictures";
import { setObjectiveArchived } from "@/lib/question-bank-actions";
import { createClient } from "@/lib/supabase/server";
import { unshareSkill } from "@/lib/unit-actions";

export const metadata: Metadata = {
  title: "Skill",
};

const filters: { status: QuestionStatus; label: string; empty: string }[] = [
  { status: "active", label: "Active", empty: "No active questions. Students only get active questions." },
  { status: "draft", label: "Drafts", empty: "No drafts." },
  { status: "archived", label: "Archived", empty: "No archived questions." },
];

// A skill as seen from one class (docs/navigation-redesign-tech.md §3.3).
export default function SkillPage({ params, searchParams }: PageProps<"/classes/[id]/skills/[skillId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, skillId }, query]) => (
          <Skill
            courseId={id}
            skillId={skillId}
            status={filters.find((f) => f.status === query.status)?.status ?? "active"}
            undescribed={query.pictures === "undescribed"}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Skill({ courseId, skillId, status, undescribed }: { courseId: string; skillId: string; status: QuestionStatus; undescribed: boolean }) {
  const { teacherId } = await requireClassTeacher(courseId, "edit");
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  const supabase = await createClient();
  const [detail, objective, passages] = await Promise.all([
    getClassSkill(content, skillId),
    getObjective(teacherId, skillId),
    skillPassages(supabase, teacherId, skillId).catch((): BankPassage[] => []),
  ]);
  if (!detail || !objective) notFound();
  const { skill, unit } = detail;
  const others = skill.otherClasses.map((c) => c.name);
  const sharedNote = sharedEditNote(others);
  const shared = sharedWithLabel(others);
  const questions = objective.questions.filter((q) => q.status === status);
  const filter = filters.find((f) => f.status === status)!;
  const base = skillPath(courseId, skillId);
  // Shared passages (K5): each passage's questions together under it; earlier
  // versions only while one of their questions is in this list.
  const groups = passages
    .filter((p) => !p.earlier || questions.some((q) => q.passageId === p.id))
    .map((p) => ({ passage: p, questions: questions.filter((q) => q.passageId === p.id) }));
  const grouped = new Set(groups.flatMap((g) => g.questions.map((q) => q.id)));
  const loose = questions.filter((q) => !grouped.has(q.id));
  // Numbers run on through the groups, then the questions on their own.
  const starts: number[] = [];
  let looseStart = 0;
  for (const g of groups) {
    starts.push(looseStart);
    looseStart += g.questions.length;
  }
  // "Pictures without a description": only those questions, numbered as in
  // the whole list, so a question keeps its number.
  const missing = questions.filter((q) => undescribedCount(q.pictures) > 0);
  const shown = (list: typeof questions) => (undescribed ? list.filter((q) => undescribedCount(q.pictures) > 0) : list);
  const statusHref = (st: QuestionStatus, pics = undescribed) => {
    const q = [st === "active" ? "" : `status=${st}`, pics ? "pictures=undescribed" : ""].filter(Boolean).join("&");
    return q ? `${base}?${q}` : base;
  };
  const picturesHref = statusHref(status, !undescribed);
  const row = (q: (typeof questions)[number], number: number) => (
    <QuestionRow
      key={q.id}
      question={q}
      number={number}
      courseId={courseId}
      objectiveId={skillId}
      archivedSkill={skill.archived}
      stats={questionStats(detail, content, q.id)}
      held={detail.held.find((h) => h.questionId === q.id) ?? null}
    />
  );

  return (
    <div className="space-y-6">
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={classUnitsPath(courseId)} className="font-medium hover:text-slate-900">
            {unit?.title ?? "No unit"}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{skill.title}</span>
        </nav>

        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">Skill</span>
              {skill.code && <span className="font-mono text-sm text-slate-500">{skill.code}</span>}
              {skill.archived && <StatusBadge tone="slate">Archived</StatusBadge>}
              {shared && <StatusBadge tone="slate">{shared}</StatusBadge>}
            </div>
            <h1 className="mt-1 page-title">{skill.title}</h1>
            {skill.description && <p className="mt-2 max-w-2xl whitespace-pre-wrap text-slate-600">{skill.description}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SeeAsStudent />
            <Link href={skillEditPath(courseId, skillId)} className={secondaryButtonClass}>
              Edit
            </Link>
          </div>
        </header>
      </PageTop>

      {sharedNote && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">{sharedNote}</p>
      )}

      {skill.archived && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-700">
          {skill.home ? (
            <>
              <span>This skill is archived. Unarchive it to add or change questions.</span>
              <ActionButton
                action={setObjectiveArchived.bind(null, skillId, false)}
                label="Unarchive"
                pendingLabel="Unarchiving…"
                tone="primary"
              />
            </>
          ) : (
            <span>This skill is archived. It can be unarchived from {skill.homeCourse.name}.</span>
          )}
        </div>
      )}

      <Stats content={content} detail={detail} objective={objective} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 bar px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold">Questions</h2>
            <div className="flex gap-1.5">
              {filters.map((f) => (
                <Link
                  key={f.status}
                  href={statusHref(f.status)}
                  aria-current={f.status === status ? "page" : undefined}
                  scroll={false}
                  className="chip"
                >
                  {f.label} ({objective.counts[f.status]})
                </Link>
              ))}
            </div>
            {(missing.length > 0 || undescribed) && (
              <Link
                href={picturesHref}
                aria-current={undescribed ? "true" : undefined}
                scroll={false}
                data-testid="undescribed-filter"
                className={`inline-flex h-7 items-center rounded-full border px-3 text-xs font-medium ${
                  undescribed ? "border-amber-600 bg-amber-600 text-white" : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                }`}
              >
                {undescribed ? "✕ " : ""}Pictures without a description ({missing.length})
              </Link>
            )}
          </div>
          {!skill.archived && (
            <div className="flex flex-wrap gap-2">
              <Link href={skillImportPath(courseId, skillId)} className={secondaryButtonClass}>
                Import
              </Link>
              <Link href={newPassagePath(courseId, skillId)} className={secondaryButtonClass}>
                <PlusIcon className="size-4" />
                New passage
              </Link>
              <AddQuestionButton courseId={courseId} skill={{ id: skillId, title: skill.title }} label="+ New question" className={primaryButtonClass} />
            </div>
          )}
        </div>
        <div className="hidden grid-cols-[2rem_minmax(0,1fr)_7rem_9rem] gap-3 border-b border-slate-100 px-5 py-2 text-xs font-medium text-slate-500 sm:grid">
          <span>#</span>
          <span>Question</span>
          <span>Status</span>
          <span>Correct this year</span>
        </div>
        {undescribed && (
          <p className="border-b border-slate-100 bg-amber-50 px-5 py-2.5 text-sm text-amber-900" data-testid="undescribed-note">
            {missing.length === 0
              ? "Every picture in these questions has a description."
              : "Students using a screen reader hear nothing for a picture with no description. Open a question to describe its pictures."}
          </p>
        )}
        {groups.map((g, i) => (undescribed && shown(g.questions).length === 0 ? null : (
          <section
            key={g.passage.id}
            id={`passage-${g.passage.id}`}
            aria-label={`Passage: ${g.passage.title}`}
            className="scroll-mt-6 border-b border-slate-100"
            data-testid="passage-group"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-5 py-2.5">
              <p className="min-w-0 text-sm text-slate-700">
                <span className="font-medium text-slate-500">Passage:</span>{" "}
                <span className="font-semibold text-slate-900">{g.passage.title}</span>
                {g.passage.earlier && <span className="text-slate-500"> (earlier version, kept for answers students gave)</span>}
              </p>
              <div className="flex flex-wrap gap-3 text-sm font-medium">
                <Link href={passageEditPath(courseId, skillId, g.passage.id)} className="text-brand-700 hover:underline">
                  {skill.archived ? "View passage" : "Edit passage"}
                </Link>
                {!skill.archived && !g.passage.earlier && (
                  <Link href={`${newQuestionPath(courseId, skillId)}?passage=${g.passage.id}`} className="text-brand-700 hover:underline">
                    + Add a question about it
                  </Link>
                )}
              </div>
            </div>
            {g.questions.length === 0 ? (
              <p className="px-5 py-3 text-sm text-slate-500 sm:pl-10">No {status} questions about this passage.</p>
            ) : (
              <ol className="sm:pl-5">{g.questions.map((q, j) => (shown([q]).length ? row(q, starts[i] + j + 1) : null))}</ol>
            )}
          </section>
        )))}
        {questions.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">{filter.empty}</p>
        ) : (
          loose.length > 0 && <ol>{loose.map((q, j) => (shown([q]).length ? row(q, looseStart + j + 1) : null))}</ol>
        )}
      </Card>
      <p className="text-sm text-slate-500">
        Correct this year counts practice answers from this class&rsquo;s current periods only. Percentages show once a
        question has 5 answers.
      </p>

      <Sharing content={content} detail={detail} />
    </div>
  );
}

function Stats({ content, detail, objective }: { content: ClassContent; detail: ClassSkillDetail; objective: ObjectiveDetail }) {
  // Held questions (phase 8) are active but practice can't use them yet.
  const held = detail.held.length;
  const active = objective.counts.active - held;
  // Practice can't ask the ones the teacher grades, so they don't count toward its 10.
  const heldIds = new Set(detail.held.map((h) => h.questionId));
  const youGrade = objective.questions.filter((q) => q.status === "active" && !heldIds.has(q.id) && isGraded(q.answerType)).length;
  const { ready, needed } = readiness(active - youGrade);
  const whole = detail.proficiency.find((p) => p.periodId === null);
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const perPeriod = detail.proficiency
    .filter((p) => p.periodId !== null && labelFor.has(p.periodId))
    .map((p) => ({ label: labelFor.get(p.periodId!)!, value: proficientLabel(p.active, p.proficient) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Card className="p-5">
        <h2 className="text-sm font-medium text-slate-600">Questions</h2>
        <p className="mt-1 text-2xl font-semibold text-slate-900" data-testid="skill-active">
          {active} active
          {held > 0 && (
            <span className="ml-1.5 text-base font-medium text-amber-800">
              ({held} held for a test)
            </span>
          )}
        </p>
        <p className={`mt-1 text-sm ${ready ? "text-accent-700" : "text-amber-800"}`}>
          {ready
            ? `Ready for practice (${MIN_ACTIVE_QUESTIONS} needed)`
            : `${needed} more needed for practice (${MIN_ACTIVE_QUESTIONS} needed)`}
        </p>
        {youGrade > 0 && <p className="mt-1 text-sm text-slate-600">{`Practice leaves out the ${youGrade} you grade.`}</p>}
      </Card>
      <Card className="p-5">
        <h2 className="text-sm font-medium text-slate-600">Proficient this year</h2>
        <p className="mt-1 text-2xl font-semibold text-slate-900">{proficientLabel(whole?.active ?? 0, whole?.proficient ?? 0)}</p>
        <p className="mt-1 text-sm text-slate-600">
          {perPeriod.length
            ? perPeriod.map((p) => `${shortPeriod(p.label)} ${p.value}`).join(" · ")
            : "Not in any assigned practice yet"}
        </p>
      </Card>
      <Card className="p-5">
        <h2 className="text-sm font-medium text-slate-600">Used in</h2>
        {detail.usedIn.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">No practice in this class uses it yet.</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {detail.usedIn.map((r) => (
              <li key={r.reviewId}>
                <Link href={practicePath(content.course.id, r.reviewId)} className="font-medium text-slate-900 hover:text-brand-700">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function questionStats(detail: ClassSkillDetail, content: ClassContent, questionId: string): QuestionStats {
  const rows = detail.stats.filter((s) => s.questionId === questionId);
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  return {
    all: rows.find((r) => r.periodId === null) ?? null,
    byPeriod: rows
      .filter((r) => r.periodId !== null && labelFor.has(r.periodId))
      .map((r) => ({ label: labelFor.get(r.periodId!)!, answers: r.answers, correct: r.correct }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  };
}

/** Share, stop sharing, copy, and (home class only) archive. */
function Sharing({ content, detail }: { content: ClassContent; detail: ClassSkillDetail }) {
  const { skill } = detail;
  const courseId = content.course.id;
  const has = new Set([skill.homeCourse.id, ...skill.otherClasses.map((c) => c.id)]);
  const openOthers = content.otherClasses.filter((c) => !c.archived);
  const shareTargets = openOthers.filter((c) => !has.has(c.id));
  const sharedWith = skill.home ? skill.otherClasses : [];

  return (
    <Card className="space-y-5 p-5">
      <h2 className="panel-title">Other classes</h2>
      {skill.home ? (
        sharedWith.length > 0 && (
          <ul className="space-y-1.5 text-sm">
            {sharedWith.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2">
                <span className="text-slate-700">
                  Shared with <span className="font-medium text-slate-900">{c.name}</span>
                </span>
                <ActionButton
                  action={unshareSkill.bind(null, courseId, skill.id, c.id, skill.homeCourse.id)}
                  label="Stop sharing"
                  pendingLabel="Stopping…"
                  confirmMessage={`Stop sharing this skill with ${c.name}? It stays here.`}
                />
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <span>
            Shared from <span className="font-medium text-slate-900">{skill.homeCourse.name}</span>.
          </span>
          <ActionButton
            action={unshareSkill.bind(null, courseId, skill.id, courseId, skill.homeCourse.id)}
            label="Stop sharing with this class"
            pendingLabel="Stopping…"
            confirmMessage={`Remove this skill from ${content.course.name}? It stays in ${skill.homeCourse.name}.`}
          />
        </div>
      )}
      {!skill.archived && shareTargets.length > 0 && (
        <SkillClassForm kind="share" courseId={courseId} skillId={skill.id} classes={shareTargets} />
      )}
      {openOthers.length > 0 ? (
        <SkillClassForm kind="copy" courseId={courseId} skillId={skill.id} classes={openOthers} />
      ) : (
        <p className="text-sm text-slate-500">You have no other open classes to share or copy this skill to.</p>
      )}
      {skill.home && !skill.archived && (
        <div className="border-t border-slate-100 pt-4">
          <ActionButton
            action={setObjectiveArchived.bind(null, skill.id, true)}
            label="Archive skill"
            pendingLabel="Archiving…"
            confirmMessage="Archive this skill? It can't be added to practice while archived. You can unarchive it later."
            tone="danger"
          />
        </div>
      )}
    </Card>
  );
}
