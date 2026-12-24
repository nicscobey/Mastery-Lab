import type { Metadata } from "next";
import { Suspense } from "react";
import { HomePanel } from "@/app/ui/home/panels";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { whose } from "@/lib/class-overview";
import type { FamilyClass, FamilySkill } from "@/lib/family";

export const metadata: Metadata = { title: "Skills" };

/** What the student on screen has shown in practice, class by class. */
export default function ObservedSkillsPage({ params }: PageProps<"/family/[studentId]/skills">) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedSubPage studentId={studentId} page="skills" title={(v) => `${whose(v.name)} skills`} say="Proficient means they’ve shown it reliably in practice. Developing means they’re still working on it.">
            {(v) =>
              v.classes.length === 0 ? (
                <p className="text-sm text-slate-600">Not in any classes right now.</p>
              ) : (
                v.classes.map((c) => <ClassSkills key={`${c.courseId}:${c.period}`} cls={c} skills={v.skills.filter((s) => s.courseId === c.courseId)} />)
              )
            }
          </ObservedSubPage>
        ))}
      </Suspense>
    </main>
  );
}

function ClassSkills({ cls, skills }: { cls: FamilyClass; skills: FamilySkill[] }) {
  return (
    <HomePanel title={cls.course} testId="family-class">
      <p className="px-4 pt-3 text-sm text-slate-600">{[cls.teacher, cls.period].filter(Boolean).join(" · ")}</p>
      {skills.length === 0 ? (
        <p className="px-4 pt-1 pb-3 text-sm text-slate-600">No skills practiced yet.</p>
      ) : (
        <ul className="grid gap-x-6 px-4 pt-1 pb-3 text-sm sm:grid-cols-2">
          {skills.map((s) => (
            <li key={s.skill} className="flex items-baseline justify-between gap-3 border-b border-slate-200 py-1.5">
              <span className="min-w-0">{s.skill}</span>
              <span className={s.status === "proficient" ? "shrink-0 font-semibold text-accent-700" : "shrink-0 text-slate-600"}>{s.status === "proficient" ? "Proficient" : "Developing"}</span>
            </li>
          ))}
        </ul>
      )}
    </HomePanel>
  );
}
