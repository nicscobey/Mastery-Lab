import Link from "next/link";
import { studentResourcePath } from "@/lib/paths";

// Resources a teacher shows beside an item (R3, docs/resources-design.md §4),
// as one line under the item's row. Server or browser.

type ItemKind = "practice" | "lab" | "test" | "video" | "handin";

/** "Stuck? Review: …" (practice), "Study first: …" (assessment), "See also: …" (others): resources the teacher shows beside an item (R3). */
export function linkedLead(kind: ItemKind): string {
  return kind === "practice" ? "Stuck? Review:" : kind === "test" ? "Study first:" : "See also:";
}

/** The line under a row: its lead words, then each resource as a link. */
export function LinkedResourceLine({
  kind,
  resources,
  className = "basis-full text-sm text-slate-600 sm:pl-20",
}: {
  kind: ItemKind;
  resources?: { id: string; title: string }[];
  className?: string;
}) {
  if (!resources?.length) return null;
  return (
    <p className={className} data-testid="linked-resources">
      {linkedLead(kind)}{" "}
      {resources.map((r, i) => (
        <span key={r.id}>
          {i > 0 && ", "}
          <Link href={studentResourcePath(r.id)} className="font-medium text-brand-700 underline-offset-2 hover:underline">
            {r.title}
          </Link>
        </span>
      ))}
    </p>
  );
}

