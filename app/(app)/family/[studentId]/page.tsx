import { PastClasses } from "@/app/ui/past-classes";
import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { ObservedNews } from "@/app/ui/class-news/observed-news";
import { ObservedClasses } from "@/app/ui/observed-classes";
import { AddStudent, ClassSkills, DueList } from "@/app/ui/parent-home";
import { StudentSwitch } from "@/app/ui/student-switch";
import { requireUser } from "@/lib/auth";
import { getObservedGrades } from "@/lib/class-grade-data";
import { firstNameOf } from "@/lib/class-overview";
import { isUuid } from "@/lib/classes";
import { getFamilyStudent, getLinkedStudents, splitDue } from "@/lib/family";
import { familyGradesPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Students",
};

// One linked student, read-only (docs/roles-design.md §3). Anyone not linked
// to this student gets "not found", the same as an id that doesn't exist.
export default function FamilyStudentPage({ params, searchParams }: PageProps<"/family/[studentId]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton tabs />}>
        <Student params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** The tabs, Classes first, in the address as ?tab=, so a link or a reload opens the same one. */
const TABS = [
  { id: "classes", label: "Classes" },
  { id: "coming", label: "Coming up" },
  { id: "last-week", label: "Last week" },
  { id: "skills", label: "Skills" },
];

async function Student({ params, searchParams }: Pick<PageProps<"/family/[studentId]">, "params" | "searchParams">) {
  await requireUser();
  const { studentId } = await params;
  if (!isUuid(studentId)) notFound();
  const [view, students] = await Promise.all([getFamilyStudent(studentId), getLinkedStudents()]);
  if (!view) notFound();
  const { coming, past } = splitDue(view.due);
  const asked = (await searchParams).tab;
  const tab = TABS.find((t) => t.id === asked)?.id ?? "classes";
  const { grades, past: pastGrades } = tab === "classes" ? await getObservedGrades(studentId) : { grades: new Map(), past: new Map() };
  const tabs = TABS.map((t) => ({ ...t, href: `/family/${studentId}${t.id === "classes" ? "" : `?tab=${t.id}`}` }));
  return (
    <div className="space-y-6" data-testid="family-student-page">
      <PageTop tabs>
        <div className="flex items-center gap-4 sideways:min-h-11 sideways:justify-between sideways:pb-1">
          <h1 className="page-title sideways:truncate">{view.name}</h1>
          {students.length > 1 && <StudentSwitch students={students} current={studentId} label="Change student" />}
          <PagePicker tabs={tabs} current={tab} label={view.name} />
        </div>
        <p className="mt-1 text-sm text-slate-600 sideways:hidden">What {firstNameOf(view.name)} sees. You can look, not change anything.</p>
        <PageTabs tabs={tabs} current={tab} label={view.name} shared />
      </PageTop>
      {tab === "classes" && (
        <>
          <ObservedNews studentId={studentId} />
          <section className="panel overflow-hidden" aria-labelledby="classes">
            <h2 id="classes" className="bar px-4 py-2 text-lg font-bold">
              Classes
            </h2>
            <ObservedClasses studentId={studentId} classes={view.classes} grades={grades} now={new Date().getTime()} />
          </section>
          <p className="text-sm text-slate-600">A score shows here as soon as {firstNameOf(view.name)} can see it, never before.</p>
          <Card title="Coming up" description="The next few things due, in every class.">
            <div className="px-5 py-2">
              {coming.length ? <DueList items={coming.slice(0, 5)} /> : <p className="py-2 text-sm text-slate-600">Nothing due in the next three weeks.</p>}
            </div>
          </Card>
          <PastClasses
            title={`${firstNameOf(view.name)}’s past years`}
            note={`You see what ${firstNameOf(view.name)} sees. You can look, not change anything.`}
            classes={view.past.map((c) => ({ id: `${c.courseId}:${c.period}`, courseId: c.courseId, name: c.course, teacher: c.teacher, period: c.period, schoolYear: c.schoolYear, href: familyGradesPath(studentId, c.courseId) }))}
            grades={pastGrades}
          />
          {students.length === 1 && <AddStudent />}
        </>
      )}
      {tab === "coming" && (
        <Card title="Coming up" description="The next three weeks.">
          <div className="px-5 py-2">
            {coming.length ? <DueList items={coming} /> : <p className="py-2 text-sm text-slate-600">Nothing due in the next three weeks.</p>}
          </div>
        </Card>
      )}
      {tab === "last-week" && (
        <Card title="Last week">
          <div className="px-5 py-2">
            {past.length ? <DueList items={past} /> : <p className="py-2 text-sm text-slate-600">Nothing was due last week.</p>}
          </div>
        </Card>
      )}
      {tab === "skills" && (
        <Card title="Skills" description="Proficient means they've shown it reliably in practice; Developing means they're still working on it.">
          <div className="space-y-6 px-5 py-4">
            {view.classes.length === 0 ? (
              <p className="text-sm text-slate-600">Not in any classes right now.</p>
            ) : (
              view.classes.map((c) => (
                <ClassSkills key={`${c.courseId}:${c.period}`} cls={c} skills={view.skills.filter((s) => s.courseId === c.courseId)} />
              ))
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
