import Link from "next/link";
import { EmptyLine } from "@/app/ui/home/panels";
import type { ListedGrade } from "@/lib/class-grade-data";
import type { StudentClass } from "@/lib/classes";
import { classPath } from "@/lib/paths";
import { savedText } from "@/lib/semester-close";

/** The classes a student is in this school year, each with its grade. One they were removed from says so. */
export function StudentClassList({ classes, grades }: { classes: StudentClass[]; grades: Map<string, ListedGrade> }) {
  if (classes.length === 0) return <EmptyLine>You haven&rsquo;t joined any classes this year yet.</EmptyLine>;
  return (
    <ul className="divide-y divide-slate-200">
      {classes.map((c) => {
        const now = grades.get(c.courseId)?.now;
        return (
          <li key={c.id} className="relative flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-slate-50" data-testid="student-class-link">
            <div className="min-w-0">
              <Link href={classPath(c.courseId)} className="font-semibold text-navy underline underline-offset-2 after:absolute after:inset-0 after:content-['']">
                {c.name}
              </Link>
              <p className="text-sm text-slate-600">{[c.teacherName, c.section].filter(Boolean).join(" · ")}</p>
            </div>
            {c.status === "removed" ? (
              <StatusBadge tone="slate">Removed</StatusBadge>
            ) : c.archived ? (
              <StatusBadge tone="slate">Archived</StatusBadge>
            ) : now && now.overall !== null ? (
              <b className="shrink-0 text-sm tabular-nums" data-testid="class-grade">
                {savedText(now)}
              </b>
            ) : (
              <span className="shrink-0 text-sm text-slate-600">No grade yet</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "accent" | "slate" | "amber";
  children: React.ReactNode;
}) {
  const tones = {
    accent: "bg-[#eaf6ee] text-[#00572a] ring-[#8cc3a0]",
    slate: "bg-white text-slate-900 ring-box",
    amber: "bg-[#fff4d1] text-[#573a00] ring-[#d0a02b]",
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md whitespace-nowrap px-2 py-0.5 text-sm font-semibold ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
