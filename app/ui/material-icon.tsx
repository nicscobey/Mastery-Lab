import { KindIcon } from "@/app/ui/kind-tag";
import type { MaterialKind } from "@/lib/materials";

/** The kinds that aren't work in a unit, drawn like the others (app/ui/kind-tag.tsx). */
const REST: Partial<Record<MaterialKind, React.ReactNode>> = {
  // A light bulb.
  skill: <path d="M6 11.5C6 10 3.5 9 3.5 6.2a4.5 4.5 0 0 1 9 0C12.5 9 10 10 10 11.5zM6.5 14h3" />,
  // A question mark in a circle.
  question: <path d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2M6.2 6.3A1.8 1.8 0 1 1 8.6 8c-.4.2-.6.5-.6 1M8 11.2v.1" />,
  // A small table.
  rubric: <path d="M2 3h12v10H2zM2 6.5h12M2 9.8h12M6 3v10" />,
  // A megaphone.
  news: <path d="M2.5 6.5v3h2L11 13V3L4.5 6.5zM13.2 6.2a2.5 2.5 0 0 1 0 3.6M5 9.8l1 3.7h1.800l-.8-2.700" />,
};

/** The icon of anything in a class. */
export function MaterialIcon({ kind, className = "size-5" }: { kind: MaterialKind; className?: string }) {
  if (kind !== "skill" && kind !== "question" && kind !== "rubric" && kind !== "news") return <KindIcon kind={kind} className={className} />;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {REST[kind]}
    </svg>
  );
}
