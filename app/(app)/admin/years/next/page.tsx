import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NextYearForm, type NextYearStart } from "@/app/ui/admin-next-year";
import { requireAdmin } from "@/app/ui/admin-top";
import { PageSkeleton, PageTop, backLinkClass } from "@/app/ui/page-top";
import { formatSchoolYear } from "@/lib/school-year";
import { laterDates, yearAfter } from "@/lib/school-years";
import { getSchoolYears } from "@/lib/school-years-data";
import { getAdminTerms, type AdminTerms } from "@/lib/semester-data";
import { guessQuarters } from "@/lib/semesters";

export const metadata: Metadata = {
  title: "Admin: Set up next year",
};

export default function NextYearPage() {
  return (
    <main data-testid="admin-page" className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <NextYear />
      </Suspense>
    </main>
  );
}

const NONE = { startsOn: "", s1EndsOn: "", s2StartsOn: "", endsOn: "" };
/** Next year's dates: saved, from its calendar, or this year's moved on 52 weeks. */
function startFrom(next: AdminTerms, now: AdminTerms): NextYearStart {
  const [dates, from] = next.dates ? [next.dates, "saved" as const] : next.guess ? [next.guess, next.guess.found.length ? ("calendar" as const) : ("estimate" as const)] : now.dates ? [laterDates(now.dates), "last" as const] : [NONE, "none" as const];
  if (from === "none") return { dates, q1EndsOn: "", q3EndsOn: "", from };
  const q = next.quarters[""] ?? guessQuarters(dates, [], []);
  const { startsOn, s1EndsOn, s2StartsOn, endsOn } = dates;
  return { dates: { startsOn, s1EndsOn, s2StartsOn, endsOn }, q1EndsOn: q.q1EndsOn, q3EndsOn: q.q3EndsOn, from };
}

async function NextYear() {
  await requireAdmin();
  const { current, years } = await getSchoolYears();
  const year = yearAfter(current);
  const [next, now] = await Promise.all([getAdminTerms(year), getAdminTerms()]);
  const [thisYear, found] = [years.find((y) => y.year === current), years.find((y) => y.year === year)];
  return (
    <>
      <PageTop>
        <Link href="/admin/years" className={backLinkClass}>
          ← School years
        </Link>
        <h1 className="page-title">Set up {formatSchoolYear(year)}</h1>
      </PageTop>
      <NextYearForm year={year} terms={(found?.dates ? found : thisYear)?.terms ?? "semesters"} start={startFrom(next, now)} thisYear={current} classes={thisYear?.classes ?? 0} />
    </>
  );
}
