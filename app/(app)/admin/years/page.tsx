import type { Metadata } from "next";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { GradeRequests, NextYearCard, PastYears, YearCard } from "@/app/ui/admin-years";
import { yearAfter } from "@/lib/school-years";
import { getPlannedClasses, getSchoolYears } from "@/lib/school-years-data";
import { getAdminClosing } from "@/lib/semester-close-data";
import { getAdminTerms } from "@/lib/semester-data";

export const metadata: Metadata = {
  title: "Admin: School years",
};

export default function AdminYearsPage() {
  return (
    <AdminPageFrame tab="years">
      <Years />
    </AdminPageFrame>
  );
}

async function Years() {
  await requireAdmin();
  const { current, years } = await getSchoolYears();
  const next = yearAfter(current);
  // This year, and any year before it that nobody closed: newest first, with what's in it.
  const open = years.filter((y) => !y.closedAt && y.year <= current && (y.year === current || y.classes > 0));
  // A closed year's teachers can still ask for a grade to change.
  const closed = years.filter((y) => y.closedAt && y.year <= current);
  const [loaded, checking, asked] = await Promise.all([
    Promise.all(open.map(async (y) => ({ y, closing: await getAdminClosing(y.year), terms: await getAdminTerms(y.year) }))),
    getPlannedClasses(next, true),
    Promise.all(closed.slice(0, 3).map((y) => getAdminClosing(y.year))),
  ]);
  const requests = [...loaded.map((l) => l.closing), ...asked].flatMap((c) => c.requests);
  return (
    <div className="space-y-4">
      <GradeRequests closing={{ classes: [], requests }} />
      {loaded.map(({ y, closing, terms }) => (
        <YearCard key={y.year} year={y} current={current} closing={closing} ownDates={Object.keys(terms.own).length} />
      ))}
      <NextYearCard year={next} found={years.find((y) => y.year === next) ?? null} checking={checking.length} />
      <PastYears years={closed} />
    </div>
  );
}
