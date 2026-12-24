import Link from "next/link";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Marks } from "@/app/ui/marks";
import { SkillChip, assignmentPath } from "@/app/ui/student-work";
import { MASTERY_RULE } from "@/lib/mastery-rule";
import { byMostNeeded, howCloseText, rightOfText, skillsWord } from "@/lib/student-pages";
import type { StudentCourse, StudentSkill } from "@/lib/student-pages-data";

// My skills ("Student — My skills", docs/redesign-phase-6-plan.md §3).

export const PROFICIENCY_SENTENCE = `A skill is proficient when you've answered at least ${MASTERY_RULE.distinct} different questions, getting ${MASTERY_RULE.windowRequired} of your last ${MASTERY_RULE.window} and ${MASTERY_RULE.recentRequired} of your last ${MASTERY_RULE.recent} right.`;

export function MySkills({ course }: { course: StudentCourse }) {
  const { skills } = course;
  const ended = Boolean(course.ended);
  const proficient = skills.filter((s) => s.state === "proficient");
  const developing = skills.filter((s) => s.state === "developing").sort(byMostNeeded);
  const notStarted = skills.filter((s) => s.state === "not_started");
  const unitTitle = new Map(course.units.map((u) => [u.id, u.title]));
  const pct = (n: number) => (skills.length ? (100 * n) / skills.length : 0);

  if (skills.length === 0) {
    return (
      <Card className="mt-8">
        <p className="px-5 py-6 text-sm text-slate-500">
          {ended ? "This class had no practice, so there are no skills here." : "No skills yet. They’ll appear here when your teacher assigns practice."}
        </p>
      </Card>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      <Card className="p-5">
        <p className="text-lg font-semibold text-slate-900" data-testid="skills-summary">
          Proficient in {proficient.length} of {skills.length} {skillsWord(skills.length)}
        </p>
        <p className="mt-0.5 text-sm text-slate-600">
          {developing.length} developing · {notStarted.length} not started
        </p>
        <div
          className="mt-3 h-2.5 w-full overflow-hidden rounded-full border border-box bg-white"
          role="img"
          aria-label={`${proficient.length} of ${skills.length} ${skillsWord(skills.length)} proficient`}
          data-testid="skills-bar"
        >
          <div className="h-full bg-accent-600" style={{ width: `${pct(proficient.length)}%` }} />
        </div>
        <p className="mt-3 text-sm text-slate-600" data-testid="proficiency-rule">
          {PROFICIENCY_SENTENCE}
        </p>
      </Card>

      {developing.length > 0 && (
        <Card title={ended ? `Developing (${developing.length})` : "Practice next"} description={ended ? undefined : "These need the most work. Start at the top."}>
          <ul className="divide-y divide-slate-100" data-testid="practice-next">
            {developing.map((s) => (
              <PracticeNextRow key={s.id} skill={s} ended={ended} unit={s.unitId ? (unitTitle.get(s.unitId) ?? null) : null} />
            ))}
          </ul>
        </Card>
      )}

      {notStarted.length > 0 && (
        <Card title={`Not started (${notStarted.length})`}>
          <ul className="divide-y divide-slate-100" data-testid="not-started">
            {notStarted.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{s.title}</p>
                  {s.unitId && unitTitle.get(s.unitId) && (
                    <p className="text-sm text-slate-500">{unitTitle.get(s.unitId)}</p>
                  )}
                </div>
                {s.assignmentId && !ended && (
                  <Link href={assignmentPath(s.assignmentId)} className={secondaryButtonClass}>
                    Start
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {proficient.length > 0 && <GoingWell course={course} proficient={proficient} />}
    </div>
  );
}

/**
 * "Study N skills" from Home: the skills on one quiz or test, each with its
 * level and where to practice it (docs/due-days-design.md §5.2).
 */
export function TestStudy({
  course,
  study,
}: {
  course: StudentCourse;
  study: { title: string; kind: "quiz" | "test"; skills: { id: string; title: string }[] };
}) {
  const mine = new Map(course.skills.map((s) => [s.id, s]));
  const rows = study.skills.map((s) => mine.get(s.id) ?? { id: s.id, title: s.title, state: "not_started" as const, assignmentId: null });
  const proficient = rows.filter((s) => s.state === "proficient").length;
  return (
    <Card
      className="mt-8"
      title={`Study for ${study.title}`}
      description={`The skills on this ${study.kind}. You're proficient in ${proficient} of ${rows.length}.`}
    >
      <ul className="divide-y divide-slate-100" data-testid="test-study">
        {rows.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-testid="test-study-skill">
            <SkillChip skill={s} />
            {s.assignmentId ? (
              <Link href={assignmentPath(s.assignmentId)} className={s.state === "proficient" ? secondaryButtonClass : primaryButtonClass}>
                {s.state === "proficient" ? "Review" : "Practice"}
              </Link>
            ) : (
              <span className="text-sm text-slate-500">No practice assigned for this skill yet</span>
            )}
          </li>
        ))}
      </ul>
      <p className="border-t border-slate-100 px-5 py-3 text-sm">
        <Link href={`/classes/${course.id}/skills`} className="font-medium text-brand-700 hover:text-brand-800">
          Show all my skills
        </Link>
      </p>
    </Card>
  );
}

function PracticeNextRow({ skill, unit, ended }: { skill: StudentSkill; unit: string | null; ended: boolean }) {
  return (
    <li className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_20rem_20rem] lg:items-center" data-testid="practice-next-row">
      <div className="min-w-0">
        <p className="truncate font-medium text-slate-900" data-testid="skill-name">
          {skill.title}
        </p>
        <p className="text-sm text-slate-500">
          {[unit, skill.improvingRight !== null && `↑ Improving: ${skill.improvingRight} of your last 5 right`]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="text-sm">
        <p className="mb-1 text-xs font-medium text-slate-500">Your last {MASTERY_RULE.window}</p>
        <Marks marks={skill.marks} />
      </div>
      <div className="flex items-center justify-between gap-4 lg:justify-end">
        <p className="text-sm sm:whitespace-nowrap text-slate-700" data-testid="how-close">
          <span className="font-semibold tabular-nums">{rightOfText(skill.marks)}</span>{" "}
          {!ended && <>· {howCloseText(skill.needed)}</>}
        </p>
        {skill.assignmentId && !ended && (
          <Link href={assignmentPath(skill.assignmentId)} className={primaryButtonClass}>
            Practice
          </Link>
        )}
      </div>
    </li>
  );
}

// Grouped by unit, the current unit first; the others start closed.
function GoingWell({ course, proficient }: { course: StudentCourse; proficient: StudentSkill[] }) {
  const groups = [
    ...course.units.map((u) => ({ id: u.id, title: u.title })),
    { id: null as string | null, title: "Other skills" },
  ]
    .map((g) => ({
      ...g,
      done: proficient.filter((s) => s.unitId === g.id),
      total: course.skills.filter((s) => s.unitId === g.id).length,
    }))
    .filter((g) => g.done.length > 0);
  const firstOpen = groups.find((g) => g.id === course.currentUnitId)?.id ?? groups[0]?.id;

  return (
    <Card
      title={course.ended ? `Proficient (${proficient.length})` : `Going well · proficient (${proficient.length})`}
      description={course.ended ? undefined : "Practice any of these again to keep them sharp."}
    >
      <div className="divide-y divide-slate-100" data-testid="going-well">
        {groups.map((g) => (
          <details key={g.id ?? "other"} open={g.id === firstOpen} className="px-5 py-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              {g.title} ({g.done.length} of {g.total})
            </summary>
            <div className="mt-3 flex flex-wrap gap-2">
              {g.done.map((s) => (
                <SkillChip key={s.id} skill={s} />
              ))}
            </div>
          </details>
        ))}
      </div>
    </Card>
  );
}
