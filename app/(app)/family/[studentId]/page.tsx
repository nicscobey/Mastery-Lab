import { PageTop, backLinkClass, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { PagePicker, PageTabs } from "@/app/ui/page-tabs";
import { ClassSkills, DueList } from "@/app/ui/parent-home";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { getFamilyStudent, splitDue } from "@/lib/family";
import { familyClassPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Family",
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
  const view = await getFamilyStudent(studentId);
  if (!view) notFound();
  const { coming, past } = splitDue(view.due);
  const asked = (await searchParams).tab;
  const tab = TABS.find((t) => t.id === asked)?.id ?? "classes";
  const tabs = TABS.map((t) => ({ ...t, href: `/family/${studentId}${t.id === "classes" ? "" : `?tab=${t.id}`}` }));
  return (
    <div className="space-y-6" data-testid="family-student-page">
      <PageTop tabs>
        <Link href="/family" className={`${backLinkClass} sideways:hidden`}>
          ← Family
        </Link>
        <div className="flex items-center justify-between gap-4 sideways:min-h-11 sideways:pb-1">
          <h1 className="page-title sideways:truncate">{view.name}</h1>
          <PagePicker tabs={tabs} current={tab} label={view.name} />
        </div>
        <p className="mt-1 text-sm text-slate-600 sideways:hidden">What {view.name} sees. You can look, not change anything.</p>
        <PageTabs tabs={tabs} current={tab} label={view.name} shared />
      </PageTop>
      {tab === "classes" && (
        <>
          <Card title="Classes" description="Open a class to see its Overview: the teacher, this unit, key dates and work.">
            {view.classes.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-600">Not in any classes right now.</p>
            ) : (
              <ul className="divide-y divide-slate-200" data-testid="family-classes">
                {view.classes.map((c) => (
                  <li key={`${c.courseId}:${c.period}`}>
                    <Link href={familyClassPath(studentId, c.courseId)} className="flex min-h-14 items-center justify-between gap-4 px-5 py-2.5 text-sm hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block text-base font-semibold text-brand-700 underline underline-offset-2">{c.course}</span>
                        <span className="block text-slate-600">{[c.period, c.teacher].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        {c.missing > 0 && <span className="font-semibold text-amber-800">{c.missing} missing</span>}
                        <span aria-hidden="true" className="text-lg text-navy">
                          ›
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Coming up" description="The next few things due, in every class.">
            <div className="px-5 py-2">
              {coming.length ? <DueList items={coming.slice(0, 5)} /> : <p className="py-2 text-sm text-slate-600">Nothing due in the next three weeks.</p>}
            </div>
          </Card>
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
