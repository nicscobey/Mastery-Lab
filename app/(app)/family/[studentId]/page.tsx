import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ClassSkills, DueList } from "@/app/ui/parent-home";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { getFamilyStudent, splitDue } from "@/lib/family";

export const metadata: Metadata = {
  title: "Family",
};

// One linked student, read-only (docs/roles-design.md §3). Anyone not linked
// to this student gets "not found", the same as an id that doesn't exist.
export default function FamilyStudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/family" className="text-sm font-medium text-brand-700 hover:text-brand-800">
        ← Family
      </Link>
      <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="mt-6 h-64 rounded-xl border border-slate-300 bg-white" />}>
        <Student params={params} />
      </Suspense>
    </main>
  );
}

async function Student({ params }: { params: Promise<{ studentId: string }> }) {
  await requireUser();
  const { studentId } = await params;
  if (!isUuid(studentId)) notFound();
  const view = await getFamilyStudent(studentId);
  if (!view) notFound();
  const { coming, past } = splitDue(view.due);
  return (
    <div className="mt-4 space-y-6" data-testid="family-student-page">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{view.name}</h1>
        <p className="mt-1 text-sm text-slate-600">What {view.name} sees, read-only.</p>
      </div>
      <Card title="Coming up" description="The next three weeks.">
        <div className="px-5 py-2">
          {coming.length ? <DueList items={coming} /> : <p className="py-2 text-sm text-slate-600">Nothing due in the next three weeks.</p>}
        </div>
      </Card>
      {past.length > 0 && (
        <Card title="The last week">
          <div className="px-5 py-2">
            <DueList items={past} />
          </div>
        </Card>
      )}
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
    </div>
  );
}
