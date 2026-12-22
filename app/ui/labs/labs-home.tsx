import { PageTop } from "@/app/ui/page-top";
import Link from "next/link";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import { StatusBadge } from "@/app/ui/student-class-list";
import { LabCatalog, LabPicture } from "@/app/ui/labs/lab-catalog";
import { getMyLabAttempts, type LabAttemptRow } from "@/lib/labs/attempts";
import { getLab, labPageHref, labRunHref, MODE_NAMES, visibleLabs } from "@/lib/labs/registry";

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

function LabsHeader({ text }: { text: string }) {
  return (
    <>
      <PageTop>
        <h1 className="page-title">Labs</h1>
        <p className="mt-2 max-w-xl text-slate-600">{text}</p>
      </PageTop>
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
    <section className="mt-8 overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs sm:flex" aria-labelledby="continue-title" data-testid="continue-card">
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
