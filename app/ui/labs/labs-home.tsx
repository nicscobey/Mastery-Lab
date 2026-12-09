import Link from "next/link";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LabCatalog, LabPicture } from "@/app/ui/labs/lab-catalog";
import { getMyLabAttempts, getStudentLabAttempts, type LabAttemptRow } from "@/lib/labs/attempts";
import { getLab, labPageHref, labRunHref, MODE_NAMES, reportHref, visibleLabs } from "@/lib/labs/registry";

// The Labs page (docs/labs-dashboard-design.md), one layout per role.
// Rendered inside the page's <Suspense> boundary.

import { formatScore } from "@/lib/lab-grades";

export { formatScore };

/** A student's status on one lab, for its catalog card. */
function statusesOf(attempts: LabAttemptRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const lab of new Set(attempts.map((a) => a.labId))) {
    const mine = attempts.filter((a) => a.labId === lab);
    const best = Math.max(...mine.map((a) => a.score ?? -1));
    const parts = [mine.some((a) => a.status === "in_progress") ? "In progress" : null, best >= 0 ? `Best score ${formatScore(best)}` : null];
    const text = parts.filter(Boolean).join(" · ");
    if (text) out[lab] = text;
  }
  return out;
}

export async function StudentLabs({ userId }: { userId: string }) {
  const attempts = await getMyLabAttempts(userId);
  const current = attempts.find((a) => a.status === "in_progress" && getLab(a.labId)?.status === "available");
  return (
    <>
      <LabsHeader text="Virtual labs you can do on your laptop, with Salty as your lab partner." />
      {current && <ContinueCard attempt={current} />}
      <section className="mt-8" aria-labelledby="all-labs">
        <h2 id="all-labs" className="mb-3 text-lg font-semibold text-slate-900">
          All labs
        </h2>
        <LabCatalog labs={visibleLabs(false)} audience="student" statuses={statusesOf(attempts)} />
      </section>
    </>
  );
}

export async function TeacherLabs({ userId }: { userId: string }) {
  const recent = await getStudentLabAttempts(userId);
  return (
    <>
      <LabsHeader text="Virtual labs for your classes. Preview one to see it as a student does (nothing is saved)." />
      <Card title="Recent student attempts" description="Your students' latest lab attempts, newest first." className="mt-8">
        {recent.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-600">No student has started a lab yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="recent-attempts">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-2 font-medium">Student</th>
                  <th className="px-3 py-2 font-medium">Class</th>
                  <th className="px-3 py-2 font-medium">Lab</th>
                  <th className="px-3 py-2 font-medium">Mode</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Score</th>
                  <th className="px-3 py-2 font-medium">Last activity</th>
                  <th className="px-5 py-2 font-medium">
                    <span className="sr-only">Report</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {recent.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-2.5 font-medium text-slate-900">{a.studentName}</td>
                    <td className="px-3 py-2.5">{a.classNames.join(", ") || "—"}</td>
                    <td className="px-3 py-2.5">{getLab(a.labId)?.name ?? a.labId}</td>
                    <td className="px-3 py-2.5">{MODE_NAMES[a.mode]}</td>
                    <td className="px-3 py-2.5">
                      <AttemptStatus attempt={a} />
                    </td>
                    <td className="px-3 py-2.5">{scoreText(a)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                      <LocalTime value={a.lastSavedAt} />
                    </td>
                    <td className="px-5 py-2.5 text-right whitespace-nowrap">
                      {a.status === "handed_in" && (
                        <Link href={reportHref(a.labId, a.id)} className="font-medium text-brand-700 hover:text-brand-900">
                          View report
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <section className="mt-8" aria-labelledby="lab-library">
        <h2 id="lab-library" className="mb-3 text-lg font-semibold text-slate-900">
          Lab library
        </h2>
        <LabCatalog labs={visibleLabs(true)} audience="teacher" />
      </section>
    </>
  );
}

function LabsHeader({ text }: { text: string }) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Labs</h1>
      <p className="mt-2 max-w-xl text-slate-600">{text}</p>
    </>
  );
}

/** "In progress · Trial 2 of 3", "Handed in", "Finished". */
export function AttemptStatus({ attempt }: { attempt: LabAttemptRow }) {
  if (attempt.status === "in_progress") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <StatusBadge tone="accent">In progress</StatusBadge>
        <span className="text-slate-600">{attempt.progress.label}</span>
      </span>
    );
  }
  return <StatusBadge tone="slate">{attempt.mode === "guided" ? "Handed in" : "Finished"}</StatusBadge>;
}

/** The score, "Not scored" (free play), "Scoring…" (handed in, score not stored yet), or a dash. */
export function scoreText(a: LabAttemptRow): string {
  if (a.score !== null) return formatScore(a.score);
  if (a.status !== "handed_in") return "—";
  return a.mode === "guided" ? "Scoring…" : "Not scored";
}

function ContinueCard({ attempt }: { attempt: LabAttemptRow }) {
  const lab = getLab(attempt.labId)!;
  return (
    <section className="mt-8 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs sm:flex" aria-labelledby="continue-title" data-testid="continue-card">
      <LabPicture lab={lab} className="h-28 sm:h-auto sm:w-48" />
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <p className="text-xs font-medium tracking-wide text-brand-700 uppercase">Continue where you left off</p>
          <h2 id="continue-title" className="mt-1 text-lg font-semibold text-slate-900">
            {lab.name}
          </h2>
          <p className="text-sm text-slate-600">
            {MODE_NAMES[attempt.mode]} · Attempt {attempt.number} · {attempt.progress.label} · last saved <LocalTime value={attempt.lastSavedAt} />
          </p>
        </div>
        {attempt.progress.percent !== null && <ProgressBar value={attempt.progress.percent} label={`${lab.name} progress`} />}
        <div className="flex flex-wrap gap-3">
          <a href={labRunHref(lab.id, attempt.mode, { assignment: attempt.assignmentId })} className={primaryButtonClass} data-testid="continue-resume">
            Resume lab
          </a>
          <Link href={labPageHref(lab.id, attempt.assignmentId)} className={secondaryButtonClass}>
            Lab details
          </Link>
        </div>
      </div>
    </section>
  );
}
