import Link from "next/link";

// The panels Home is made of (docs/home-news-design.md §2): one column on a
// phone, in the order `order` gives, and two on a computer.

export const homeLink = "font-semibold text-brand-700 underline underline-offset-2";
/** A row's own name, which opens it. */
export const rowLink = "font-semibold text-slate-900 underline underline-offset-2 hover:text-brand-700";

export function HomeColumns({ main, side }: { main: React.ReactNode; side: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="contents lg:block lg:space-y-4">{main}</div>
      <div className="contents lg:block lg:space-y-4">{side}</div>
    </div>
  );
}

const ORDER = ["", "order-1", "order-2", "order-3", "order-4", "order-5", "order-6", "order-7", "order-8"];

export function HomePanel({
  title,
  note,
  count,
  action,
  order = 0,
  testId,
  tour,
  children,
}: {
  title: string;
  /** Said after the title: "(9)". */
  note?: string;
  count?: React.ReactNode;
  action?: React.ReactNode;
  /** Its place on a phone, from 1. */
  order?: number;
  testId?: string;
  tour?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`panel overflow-hidden ${ORDER[order]}`} aria-label={title} data-testid={testId} data-tour={tour}>
      <header className="bar flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          {title}
          {note && ` ${note}`}
          {count}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

/** A group inside a panel: "May need help". */
export function SubHead({ children }: { children: React.ReactNode }) {
  return <h3 className="border-b border-itemline bg-weekgray px-4 py-1.5 text-sm font-bold text-navy shadow-[inset_0_-2px_0_var(--color-greenline)]">{children}</h3>;
}

export function RowList({
  children,
  testId,
  drawing,
}: {
  children: React.ReactNode;
  testId?: string;
  /** Its rows depend on the viewer's day and may still change: what's below waits (app/globals.css, data-drawing). */
  drawing?: boolean;
}) {
  return (
    <ul className="divide-y divide-slate-200 text-sm" data-testid={testId} data-drawing={drawing ? "" : undefined}>
      {children}
    </ul>
  );
}

export function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-3 text-sm text-slate-600">{children}</p>;
}

/** "See all 7", at the foot of a panel. */
export function SeeAll({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <p className="border-t border-itemline px-4 py-2.5 text-sm">
      <Link href={href} className={homeLink}>
        {children}
      </Link>
    </p>
  );
}

/** "New" or "Now", beside a name. */
export function NavyTag({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 rounded bg-navy px-1.5 text-xs font-semibold text-white">{children}</span>;
}
