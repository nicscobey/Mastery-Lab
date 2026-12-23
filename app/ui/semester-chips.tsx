import Link from "next/link";
import { termName, type Term } from "@/lib/semesters";

/** "Semester 1 · Semester 2" as links, with a class's quarters and year if it has them; the one shown is marked as the current page. */
export function SemesterChips({ terms, selected, hrefFor }: { terms: Term[]; selected: Term; hrefFor: (t: Term) => string }) {
  return (
    <div role="group" aria-label="Show semester" className="segments flex-wrap" data-testid="semester-chips">
      {terms.map((t) => (
        <Link
          key={t}
          href={hrefFor(t)}
          aria-current={t === selected ? "page" : undefined}
          className="segment"
        >
          {termName(t)}
        </Link>
      ))}
    </div>
  );
}
