import Link from "next/link";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { Marks, SkillChip, assignmentPath } from "@/app/ui/student-work";
import { MASTERY_RULE } from "@/lib/mastery-rule";
import { byMostNeeded, howCloseText, skillsWord } from "@/lib/student-pages";
import type { StudentCourse, StudentSkill } from "@/lib/student-pages-data";

// My skills ("Student — My skills", docs/redesign-phase-6-plan.md §3).

export const PROFICIENCY_SENTENCE = `A skill is proficient when you've answered at least ${MASTERY_RULE.distinct} different questions, getting ${MASTERY_RULE.windowRequired} of your last ${MASTERY_RULE.window} and ${MASTERY_RULE.recentRequired} of your last ${MASTERY_RULE.recent} right.`;

export function MySkills({ course }: { course: StudentCourse }) {
  const { skills } = course;
  const proficient = skills.filter((s) => s.state === "proficient");
  const developing = skills.filter((s) => s.state === "developing").sort(byMostNeeded);
  const notStarted = skills.filter((s) => s.state === "not_started");
  const unitTitle = new Map(course.units.map((u) => [u.id, u.title]));
  const pct = (n: number) => (skills.length ? (100 * n) / skills.length : 0);

  if (skills.length === 0) {
    return (
      <Card className="mt-8">
        <p className="px-5 py-6 text-sm text-slate-500">
          No skills yet. They&rsquo;ll appear here when your teacher assigns practice.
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
          className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
          role="img"
          aria-label={`${proficient.length} proficient, ${developing.length} developing, ${notStarted.length} not started`}
        >
          <div className="h-full bg-accent-600" style={{ width: `${pct(proficient.length)}%` }} />
          <div className="h-full bg-amber-300" style={{ width: `${pct(developing.length)}%` }} />
        </div>
        <p className="mt-3 text-sm text-slate-600" data-testid="proficiency-rule">
          {PROFICIENCY_SENTENCE}
        </p>
      </Card>

      {developing.length > 0 && (
        <Card title="Practice next" description="These need the most work. Start at the top.">
          <ul className="divide-y divide-slate-100" data-testid="practice-next">
            {developing.map((s) => (
              <PracticeNextRow key={s.id} skill={s} unit={s.unitId ? (unitTitle.get(s.unitId) ?? null) : null} />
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
                {s.assignmentId && (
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

function PracticeNextRow({ skill, unit }: { skill: StudentSkill; unit: string | null }) {
  const right = skill.marks.filter(Boolean).length;
  return (
    <li className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center" data-testid="practice-next-row">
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
        <p className="text-xs font-medium text-slate-500">Your last {MASTERY_RULE.window}</p>
        <Marks marks={skill.marks} />
      </div>
      <div className="flex items-center gap-4">
        <p className="text-sm text-slate-700" data-testid="how-close">
          <span className="font-semibold tabular-nums">
            {right} of {MASTERY_RULE.window}
          </span>{" "}
          · {howCloseText(skill.needed)}
        </p>
        {skill.assignmentId && (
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
      title={`Going well · proficient (${proficient.length})`}
      description="Practice any of these again to keep them sharp."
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
