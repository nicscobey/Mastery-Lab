"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PagePicker, PageTabs, type PageTab } from "@/app/ui/page-tabs";
import { useToGrade } from "@/app/ui/to-grade-count";
import { useUnder } from "@/app/ui/way";
import { isFullScreen, tabUnder } from "@/lib/way";

/**
 * On every page inside a class, always in the same place: the class's name and
 * its tabs, with the one the page belongs under open (docs/wayfinding-design.md
 * §1). Without room for tabs it's the name and one button that opens the list.
 * Not while grading a paper, or in a quiz or practice under way (look.css).
 */
export function ClassStrip({
  id,
  name,
  tabs,
  toGrade = 0,
  inside = false,
  way,
}: {
  id: string;
  name: string;
  /** The first is where the class's name goes. */
  tabs: PageTab[];
  /** Waiting to be graded, beside Grades. */
  toGrade?: number;
  /** In a page's column, not above it. */
  inside?: boolean;
  way?: "fresh" | "same";
}) {
  const path = usePathname();
  const said = useUnder(path);
  const waiting = useToGrade({ [id]: toGrade })[id];
  if (isFullScreen(path)) return null;
  // A teacher at a page a student has too: a file, a resource, a lab report.
  const under = said ?? (tabUnder(path) === "work" && !tabs.some((t) => t.id === "work") ? "units" : tabUnder(path));
  const current = tabs.find((t) => t.id === under)?.id ?? tabs[0].id;
  const shown = tabs.map((t) => (t.id === "grades" ? { ...t, toGrade: waiting } : t));
  return (
    <div className="class-strip print:hidden" data-testid="class-strip" data-class-id={id} data-class-name={name}>
      <div className={`flex items-end gap-x-5 ${inside ? "" : "mx-auto max-w-7xl px-4 sm:px-6 lg:px-10"}`}>
        <Link href={tabs[0].href} data-way={way ?? "fresh"} className="class-strip-name" title={name}>
          {name}
        </Link>
        <PageTabs tabs={shown} current={current} label="Class" way={way} className="max-lg:hidden" />
        <nav aria-label="Class" className="ml-auto self-center lg:hidden">
          <PagePicker tabs={shown} current={current} label="Class" way={way} />
        </nav>
      </div>
    </div>
  );
}

/** Its place while the class loads, so the page under it doesn't move. A page that fills the screen (data-fills-screen) has none. */
export function ClassStripPlace() {
  return <div className="class-strip" aria-hidden="true" />;
}
