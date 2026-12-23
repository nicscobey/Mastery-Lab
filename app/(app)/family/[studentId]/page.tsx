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

/** The tabs, in the address as ?tab=, so a link or a reload opens the same one. */
const TABS = [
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
  const tab = TABS.find((t) => t.id === asked)?.id ?? "coming";
  const tabs = TABS.map((t) => ({ ...t, href: `/family/${studentId}${t.id === "coming" ? "" : `?tab=${t.id}`}` }));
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
