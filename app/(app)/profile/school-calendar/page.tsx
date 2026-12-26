import { PageTop, backLinkClass, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SchoolCalendarSetup, SchoolCalendarView } from "@/app/ui/school-calendar";
import { requireTeacher } from "@/lib/auth";
import { todayIn } from "@/lib/school-calendar";
import { getSchoolCalendarPage } from "@/lib/school-calendar-data";

export const metadata: Metadata = {
  title: "School calendar",
};

// Profile → School calendar (docs/due-days-design.md §3): setup by Calendar
// ID or by hand, kinds of day and their bell times, linking periods, the
// year at a glance, and the due times a change would move.
export default function SchoolCalendarPage({ searchParams }: PageProps<"/profile/school-calendar">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then((q) => (
          <Calendar year={typeof q.year === "string" ? q.year : undefined} />
        ))}
      </Suspense>
    </main>
  );
}

async function Calendar({ year }: { year?: string }) {
  const user = await requireTeacher();
  const page = await getSchoolCalendarPage({ teacherId: user.id }, year);
  const today = todayIn(page.calendar?.timeZone ?? "America/Los_Angeles", new Date());
  return (
    <>
      <PageTop>
        <Link href="/profile" className={backLinkClass}>
          ← Profile
        </Link>
        <h1 className="mt-1 page-title">School calendar {page.schoolYear}</h1>
      </PageTop>
      {page.calendar ? (
        <SchoolCalendarView page={page} calendar={page.calendar} today={today} />
      ) : (
        <SchoolCalendarSetup schoolYear={page.schoolYear} canCopyLastYear={page.canCopyLastYear} />
      )}
    </>
  );
}
