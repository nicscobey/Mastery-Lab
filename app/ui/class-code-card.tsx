import { EditorsOnly } from "@/app/ui/class-role";
import { ConfirmButton, SubmitButton } from "@/app/ui/confirm-button";
import { CopyCode } from "@/app/ui/copy-code";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { StatusBadge } from "@/app/ui/student-class-list";
import { rotateJoinCode, setJoinCodeEnabled } from "@/lib/class-actions";
import type { PeriodCard } from "@/lib/students";

/** One period on the Students tab: its student count and class code, with Copy code, New code and Turn off / on. */
export function ClassCodeCard({ period, closed = false }: { period: PeriodCard; /** The class is closed: no code, only who was in it. */ closed?: boolean }) {
  const code = period.code;
  const expired = code?.expiresAt ? new Date(code.expiresAt) <= new Date() : false;
  const usable = Boolean(code?.enabled && !expired && !period.archived);
  const headingId = `period-${period.id}`;
  if (closed) {
    return (
      <section aria-labelledby={headingId} className="panel px-5 py-3">
        <h3 id={headingId} className="text-base font-semibold text-slate-900">
          {period.label} · {period.activeStudents} {period.activeStudents === 1 ? "student" : "students"}
        </h3>
      </section>
    );
  }
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-wrap items-center justify-between gap-4 panel px-5 py-4"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={headingId} className="text-base font-semibold text-slate-900">
            {period.label} · {period.activeStudents} {period.activeStudents === 1 ? "student" : "students"}
          </h3>
          {period.archived ? (
            <StatusBadge tone="slate">Archived</StatusBadge>
          ) : (
            !usable && <StatusBadge tone="slate">{expired ? "Code expired" : "Code off"}</StatusBadge>
          )}
        </div>
        <p className="text-sm text-slate-600">
          {period.archived
            ? "Archived periods can't be joined."
            : usable
              ? "Class code · students join from their Home page."
              : "Students can't join with this code until you turn it on."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <EditorsOnly>
        {code && (
          <div className="w-52">
            <CopyCode code={code.code} testId={`class-code-${period.id}`} muted={!usable} />
          </div>
        )}
        {code && !period.archived && (
          <div className="flex flex-wrap gap-2">
            <form action={setJoinCodeEnabled.bind(null, period.id, !code.enabled)}>
              <SubmitButton pendingLabel="Saving…" className={secondaryButtonClass}>
                {code.enabled ? "Turn off" : "Turn on"}
              </SubmitButton>
            </form>
            <form action={rotateJoinCode.bind(null, period.id)}>
              <ConfirmButton
                confirmMessage={`Replace the class code for ${period.label}? The current code will stop working. Students already in the period stay.`}
                pendingLabel="Replacing…"
                className={secondaryButtonClass}
              >
                New code
              </ConfirmButton>
            </form>
          </div>
        )}
        </EditorsOnly>
      </div>
    </section>
  );
}
