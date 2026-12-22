import Link from "next/link";
import { TERMS, termName, type Term } from "@/lib/semesters";

/** "Semester 1 · Semester 2" as links; the one shown is marked as the current page. */
export function SemesterChips({ selected, hrefFor }: { selected: Term; hrefFor: (t: Term) => string }) {
  return (
    <div role="group" aria-label="Show semester" className="flex flex-wrap gap-1.5" data-testid="semester-chips">
      {TERMS.map((t) => (
        <Link
          key={t}
          href={hrefFor(t)}
          aria-current={t === selected ? "page" : undefined}
          className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium ${
            t === selected ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {termName(t)}
        </Link>
      ))}
    </div>
  );
}
