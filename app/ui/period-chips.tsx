import Link from "next/link";
import { shortPeriod } from "@/lib/class-units";

/** "All periods, P2, P3 …" as links; the selected one is marked as the current page. */
export function PeriodChips({
  periods,
  selectedId,
  allHref,
  hrefFor,
}: {
  periods: { id: string; label: string }[];
  selectedId: string | null;
  allHref: string;
  hrefFor: (periodId: string) => string;
}) {
  if (periods.length < 2) return null;
  return (
    <div role="group" aria-label="Show period" className="flex flex-wrap gap-1.5">
      <Chip href={allHref} pressed={selectedId === null}>
        All periods
      </Chip>
      {periods.map((p) => (
        <Chip key={p.id} href={hrefFor(p.id)} pressed={selectedId === p.id}>
          {shortPeriod(p.label)}
        </Chip>
      ))}
    </div>
  );
}

function Chip({ href, pressed, children }: { href: string; pressed: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={pressed ? "page" : undefined}
      className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium ${
        pressed ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      }`}
    >
      {children}
    </Link>
  );
}
