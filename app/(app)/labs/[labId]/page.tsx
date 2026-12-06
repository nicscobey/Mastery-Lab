import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LabPicture } from "@/app/ui/labs/lab-catalog";
import { AttemptStatus, scoreText } from "@/app/ui/labs/labs-home";
import { LabStartPanel, type InProgress } from "@/app/ui/labs/lab-start-panel";
import { requireUser } from "@/lib/auth";
import { getMyLabAttempts } from "@/lib/labs/attempts";
import { getLab, MODE_NAMES, reportHref } from "@/lib/labs/registry";

export const metadata: Metadata = {
  title: "Lab",
};

// A lab's page (docs/labs-dashboard-design.md): about the lab, the start
// panel, and the student's own attempts. The lab opens full screen from here,
// never from a single click on a catalog card.
export default function LabPage({ params }: PageProps<"/labs/[labId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/labs" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Labs
      </Link>
      <Suspense fallback={<div className="mt-6 h-96 rounded-xl bg-slate-200/50" aria-busy="true" aria-label="Loading the lab" />}>
        {params.then(({ labId }) => (
          <LabDetail labId={labId} />
        ))}
      </Suspense>
    </main>
  );
}

async function LabDetail({ labId }: { labId: string }) {
  const user = await requireUser();
  const lab = getLab(labId);
  // Coming-soon labs are shown to teachers only.
  if (!lab || (lab.status !== "available" && !user.isTeacher)) notFound();
  const attempts = user.isTeacher || lab.status !== "available" ? [] : (await getMyLabAttempts(user.id)).filter((a) => a.labId === lab.id);
  const inProgress: InProgress = {};
  for (const a of attempts) {
    if (a.status === "in_progress" && !inProgress[a.mode]) inProgress[a.mode] = { number: a.number, label: a.progress.label };
  }
  // The mode chosen first: that of the attempt the student last worked on.
  const initialMode = attempts.find((a) => a.status === "in_progress")?.mode;

  return (
    <>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_24rem]">
        <div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <LabPicture lab={lab} className="h-44" />
          </div>
          <p className="mt-5 flex items-center gap-2 text-xs font-medium tracking-wide text-brand-700 uppercase">
            {lab.unit}
            {lab.status === "coming_soon" && <StatusBadge tone="slate">Coming soon</StatusBadge>}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{lab.name}</h1>
          <p className="mt-3 max-w-2xl text-slate-700">{user.isTeacher ? lab.teacherSummary : lab.story}</p>
          {user.isTeacher && lab.story && <p className="mt-3 max-w-2xl text-slate-600">Students read: “{lab.story}”</p>}
          <p className="mt-3 text-sm text-slate-600">
            About {lab.minutes} minutes · {lab.trials}
            {user.isTeacher && lab.standards.length > 0 && ` · ${lab.standards.join(", ")}`}
          </p>
          {lab.steps.length > 0 && (
            <>
              <h2 className="mt-6 text-lg font-semibold text-slate-900">What you&apos;ll do</h2>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-slate-700">
                {lab.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </>
          )}
        </div>
        <aside>
          {lab.status === "available" ? (
            <Card className="p-5">
              <LabStartPanel labId={lab.id} modes={lab.modes} audience={user.isTeacher ? "teacher" : "student"} inProgress={inProgress} initialMode={initialMode} />
            </Card>
          ) : (
            <Card className="p-5">
              <p className="text-sm text-slate-700">This lab isn&apos;t ready yet. Students don&apos;t see it until it is.</p>
            </Card>
          )}
        </aside>
      </div>

      {!user.isTeacher && lab.status === "available" && (
        <Card title="Your attempts" className="mt-10">
          {attempts.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-600">You haven&apos;t started this lab yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="your-attempts">
              {[...attempts]
                .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
                .map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold text-slate-900">Attempt {a.number}</span>
                      <span className="text-slate-600">{MODE_NAMES[a.mode]}</span>
                      <span className="text-slate-600">
                        <LocalTime value={a.startedAt} dateOnly />
                      </span>
                      <AttemptStatus attempt={a} />
                    </div>
                    <div className="flex items-center gap-4">
                      {a.status === "handed_in" && <span className="font-semibold text-slate-900">{scoreText(a)}</span>}
                      {a.status === "handed_in" && (
                        <Link href={reportHref(lab.id, a.id)} className="font-medium text-brand-700 hover:text-brand-900">
                          View report
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
