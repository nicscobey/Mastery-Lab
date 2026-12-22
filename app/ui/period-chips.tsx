import Link from "next/link";
import { shortPeriod } from "@/lib/class-units";

/** "All periods, P2, P3 …" as links; the selected one is marked as the current page. They sit in the blue top. */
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
    <div role="group" aria-label="Show period" className="flex flex-wrap gap-1.5 sideways:max-w-72 sideways:flex-nowrap sideways:overflow-x-auto">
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
      className={`inline-flex h-9 items-center rounded-full border-[1.5px] border-white px-3 text-sm max-sm:h-11 sideways:h-9 ${
        pressed ? "bg-white font-bold text-navy" : "font-medium text-white hover:bg-white/14"
      }`}
    >
      {children}
    </Link>
  );
}
