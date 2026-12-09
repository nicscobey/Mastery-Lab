import Link from "next/link";
import { LocalTime } from "@/app/ui/local-time";
import { ProgressBar } from "@/app/ui/progress-bar";
import type { StudentAssignment, StudentSkill } from "@/lib/student-pages-data";
import { SKILL_STATE_WORDS, skillsWord } from "@/lib/student-pages";

// Pieces shared by the student's Home, class page and My skills
// (docs/redesign-phase-6-plan.md).

export const assignmentPath = (id: string) => `/assignments/${id}`;
export const attemptPath = (id: string) => `/attempts/${id}`;
export const studentSkillsPath = (courseId: string) => `/classes/${courseId}/skills`;

/** "Practice" now; Test and Lab arrive with phases 7 and 8. */
export function KindLabel() {
  return (
    <span className="inline-flex w-16 shrink-0 justify-center rounded-md bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent-700">
      Practice
    </span>
  );
}

export function assignmentAction(a: StudentAssignment) {
  if (a.inProgressAttemptId) return { label: "Resume", href: attemptPath(a.inProgressAttemptId) };
  return { label: a.answered ? "Practice" : "Start", href: assignmentPath(a.id) };
}

export function skillsLine(a: { skillsProficient: number; skillsTotal: number }) {
  return `${a.skillsProficient} of ${a.skillsTotal} ${skillsWord(a.skillsTotal)} proficient`;
}

/** One assignment: label, title, class, progress, due date and its button. */
export function AssignmentRow({ a, showClass = true }: { a: StudentAssignment; showClass?: boolean }) {
  const action = assignmentAction(a);
  const pct = a.skillsTotal > 0 ? (100 * a.skillsProficient) / a.skillsTotal : 0;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5" data-testid="student-assignment">
      <KindLabel />
      <div className="min-w-0 flex-1 basis-48">
        <Link href={assignmentPath(a.id)} className="block truncate font-medium text-slate-900 hover:text-brand-700">
          {a.title}
        </Link>
        <p className="mt-0.5 truncate text-sm text-slate-500">
          {[showClass ? a.className : null, a.mode === "graded" ? "Graded" : null].filter(Boolean).join(" · ")}
          {a.dueAt && (
            <>
              {showClass || a.mode === "graded" ? " · " : ""}due <LocalTime value={a.dueAt} monthDay />
            </>
          )}
        </p>
      </div>
      <div className="flex w-44 items-center gap-2">
        <div className="flex-1">
          <ProgressBar value={pct} label={`${a.title}: ${skillsLine(a)}`} />
        </div>
      </div>
      <span className="w-36 text-sm text-slate-600 tabular-nums">{skillsLine(a)}</span>
      {a.state === "done" ? (
        <span className="w-24 text-right text-sm font-medium text-accent-700">
          Done{a.mode === "graded" && a.gradePct !== null ? ` · ${Math.round(a.gradePct)}%` : ""}
        </span>
      ) : a.state === "past_due" ? (
        <span className="w-24 text-right text-sm font-medium text-amber-700">Past due</span>
      ) : (
        <Link href={action.href} className="w-24 text-right text-sm font-semibold text-brand-700 hover:text-brand-800">
          {action.label} &rarr;
        </Link>
      )}
    </li>
  );
}

const CHIP_TONE = {
  proficient: "border-accent-200 bg-accent-50 text-accent-800",
  developing: "border-amber-200 bg-amber-50 text-amber-800",
  not_started: "border-slate-200 bg-white text-slate-600",
} as const;
const CHIP_MARK = { proficient: "✓", developing: "◐", not_started: "○" } as const;

/** A skill with its state as a mark and in words. */
export function SkillChip({ skill }: { skill: Pick<StudentSkill, "title" | "state"> }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${CHIP_TONE[skill.state]}`}
      data-testid="skill-chip"
    >
      <span aria-hidden="true">{CHIP_MARK[skill.state]}</span>
      {skill.title}
      <span className="font-normal opacity-80">· {SKILL_STATE_WORDS[skill.state]}</span>
    </span>
  );
}

/** ✓ / ✕ marks, oldest to newest, with a label for screen readers. */
export function Marks({ marks }: { marks: boolean[] }) {
  const right = marks.filter(Boolean).length;
  const oldestFirst = [...marks].reverse();
  return (
    <span
      role="img"
      aria-label={`${right} of your last ${marks.length} right`}
      className="inline-flex gap-0.5 font-mono text-sm"
      data-testid="last-10"
    >
      {oldestFirst.map((r, i) => (
        <span key={i} aria-hidden="true" className={r ? "text-accent-700" : "text-rose-600"}>
          {r ? "✓" : "✕"}
        </span>
      ))}
      {marks.length === 0 && <span className="text-slate-400">No answers yet</span>}
    </span>
  );
}
