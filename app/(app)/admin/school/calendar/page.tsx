import type { Metadata } from "next";
import { SchoolCalendarFirst, SchoolCalendarTeachers } from "@/app/ui/admin/school-calendar-setup";
import { YourSchoolFrame, requireAdmin } from "@/app/ui/admin-top";
import { SchoolCalendarSetup, SchoolCalendarView } from "@/app/ui/school-calendar";
import { todayIn } from "@/lib/school-calendar";
import { getCalendarUse, getSchoolCalendarPage, getTeachersCalendars } from "@/lib/school-calendar-data";

export const metadata: Metadata = { title: "Admin: Calendar and bell schedule" };

/** One calendar for the whole school (docs/many-schools-design.md §5): every teacher's is kept the same as it. ?year= another year. */
export default function SchoolCalendarAdminPage({ searchParams }: PageProps<"/admin/school/calendar">) {
  return <YourSchoolFrame title="Calendar and bell schedule">{searchParams.then((q) => <Calendar year={typeof q.year === "string" ? q.year : undefined} />)}</YourSchoolFrame>;
}

async function Calendar({ year }: { year?: string }) {
  await requireAdmin();
  const page = await getSchoolCalendarPage("school", year);
  if (page.calendar) {
    const use = await getCalendarUse(page.calendar.id);
    return (
      <div className="space-y-4">
        <SchoolCalendarTeachers calendarId={page.calendar.id} {...use} />
        <SchoolCalendarView page={page} calendar={page.calendar} today={todayIn(page.calendar.timeZone, new Date())} forSchool />
      </div>
    );
  }
  const made = await getTeachersCalendars(page.schoolYear);
  const setup = <SchoolCalendarSetup schoolYear={page.schoolYear} canCopyLastYear={page.canCopyLastYear} forSchool />;
  return made.length > 0 ? <SchoolCalendarFirst made={made}>{setup}</SchoolCalendarFirst> : setup;
}
