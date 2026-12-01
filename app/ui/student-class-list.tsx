import type { StudentClass } from "@/lib/classes";

function classLabel(c: { section: string | null; schoolYear: string | null }) {
  return [c.section, c.schoolYear].filter(Boolean).join(" · ");
}

/** The classes a student belongs to (or used to). */
export function StudentClassList({ classes }: { classes: StudentClass[] }) {
  if (classes.length === 0) {
    return (
      <p className="px-5 py-6 text-sm text-slate-500">
        You haven&rsquo;t joined any classes yet.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {classes.map((c) => (
        <li key={c.id} className="flex items-start justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{c.name}</p>
            <p className="mt-0.5 truncate text-sm text-slate-500">
              {[c.teacherName, classLabel(c)].filter(Boolean).join(" · ")}
            </p>
          </div>
          {c.status === "removed" ? (
            <StatusBadge tone="slate">Removed</StatusBadge>
          ) : c.archived ? (
            <StatusBadge tone="slate">Archived</StatusBadge>
          ) : (
            <StatusBadge tone="emerald">Enrolled</StatusBadge>
          )}
        </li>
      ))}
    </ul>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "emerald" | "slate" | "amber";
  children: React.ReactNode;
}) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    slate: "bg-slate-100 text-slate-600 ring-slate-500/20",
    amber: "bg-amber-50 text-amber-700 ring-amber-600/20",
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md whitespace-nowrap px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export { classLabel };
