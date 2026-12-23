import Link from "next/link";
import { LocalTime } from "@/app/ui/local-time";
import { StatusBadge } from "@/app/ui/student-class-list";
import type { StudentProgressRow } from "@/lib/dashboard";
import { practiceStudentPath } from "@/lib/paths";

/** One row per student: mastery, objectives mastered, sessions and last activity. */
export function StudentProgressTable({
  rows,
  objectiveCount,
  graded,
  courseId,
  reviewId,
  classId,
}: {
  rows: StudentProgressRow[];
  objectiveCount: number;
  graded: boolean;
  courseId: string;
  reviewId: string;
  classId: string;
}) {
  if (rows.length === 0) {
    return <p className="px-5 py-5 text-sm text-slate-500">No students in this period yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="site-table w-full text-sm">
        <thead>
          <tr>
            <th scope="col" className="px-5 py-2.5">Student</th>
            <th scope="col" className="px-3 py-2.5 text-right">Proficiency</th>
            {graded && (
              <th scope="col" className="px-3 py-2.5 text-right">Best by deadline</th>
            )}
            <th scope="col" className="px-3 py-2.5 text-right">Proficient</th>
            <th scope="col" className="px-3 py-2.5 text-right">Fluent</th>
            <th scope="col" className="px-3 py-2.5 text-right">Sessions</th>
            <th scope="col" className="px-5 py-2.5">Last active</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.studentId} data-testid="student-progress-row">
              <td className="px-5 py-3">
                <Link
                  href={practiceStudentPath(courseId, reviewId, classId, r.studentId)}
                  title="Activity log"
                  className={`hover:underline ${r.removed ? "text-slate-500" : "font-medium text-slate-900"}`}
                >
                  {r.name}
                </Link>
                {r.removed && (
                  <span className="ml-2">
                    <StatusBadge tone="slate">Removed</StatusBadge>
                  </span>
                )}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {r.started ? (
                  <span className={r.currentPct === 100 ? "font-semibold text-accent-700" : "font-medium text-slate-900"}>
                    {Math.round(r.currentPct)}%
                  </span>
                ) : (
                  <span className="text-slate-400">Not started</span>
                )}
              </td>
              {graded && (
                <td className="px-3 py-3 text-right text-slate-700 tabular-nums">
                  {r.bestPctBeforeDue === null ? "—" : `${Math.round(r.bestPctBeforeDue)}%`}
                </td>
              )}
              <td className="px-3 py-3 text-right text-slate-700 tabular-nums">
                {r.objectivesMastered}/{objectiveCount}
              </td>
              <td className="px-3 py-3 text-right text-slate-700 tabular-nums">
                {r.objectivesFluent}/{objectiveCount}
              </td>
              <td className="px-3 py-3 text-right text-slate-700 tabular-nums">{r.sessions}</td>
              <td className="px-5 py-3 text-slate-600">
                {r.lastActivityAt ? <LocalTime value={r.lastActivityAt} /> : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
