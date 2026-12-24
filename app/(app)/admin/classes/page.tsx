import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/app/ui/card";
import { MeetsCell, YearMenu } from "@/app/ui/admin-meets";
import { WaitingClass } from "@/app/ui/admin-waiting-class";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { ReopenClass } from "@/app/ui/admin-reopen-class";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { formatSchoolYear, normalizeSchoolYear } from "@/lib/school-year";
import { classCount, meetsText, periodsText, yearAfter, yearLabel } from "@/lib/school-years";
import { getPlannedClasses, getSchoolYears, getTeachers, getYearClasses } from "@/lib/school-years-data";

export const metadata: Metadata = {
  title: "Admin: Classes",
};

// ?year= another school year; ?made= how many were just made.
export default function AdminClassesPage({ searchParams }: PageProps<"/admin/classes">) {
  return (
    <AdminPageFrame
      tab="classes"
      actions={
        <Link href="/admin/classes/new" className={primaryButtonClass}>
          + New classes
        </Link>
      }
    >
      {searchParams.then((q) => (
        <Classes asked={typeof q.year === "string" ? normalizeSchoolYear(q.year) : null} made={Number(q.made) || 0} />
      ))}
    </AdminPageFrame>
  );
}

async function Classes({ asked, made }: { asked: string | null; made: number }) {
  await requireAdmin();
  const { current, years } = await getSchoolYears();
  const known = years.some((y) => y.year === yearAfter(current)) ? years : [{ year: yearAfter(current), closedAt: null }, ...years];
  const year = known.find((y) => y.year === asked)?.year ?? current;
  const [classes, waiting] = await Promise.all([getYearClasses(year), getPlannedClasses(year)]);
  const teachers = waiting.length > 0 ? await getTeachers() : [];
  const closed = Boolean(known.find((y) => y.year === year)?.closedAt);
  return (
    <div className="space-y-4">
      {made > 0 && (
        <Message kind="good" role="status">
          <p>
            <b>Made {classCount(made)}.</b> Each teacher sees theirs on their Home now.
          </p>
        </Message>
      )}
      <YearMenu years={known.map((y) => [y.year, yearLabel(y, current)])} year={year} path="/admin/classes" />
      <Card title={`Classes, ${formatSchoolYear(year)}`} count={<span className="font-semibold">{classes.length + waiting.length}</span>}>
        {classes.length + waiting.length === 0 ? (
          <p className="px-4 py-4 text-sm">No classes yet. Press + New classes to add them.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="site-table w-full min-w-[40rem] text-sm" data-testid="year-classes">
              <thead>
                <tr>
                  {["Class", "Teacher", "Periods", "Students", "Meets"].map((h) => (
                    <th key={h} className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {waiting.map((c) => (
                  <tr key={c.id} data-testid="waiting-class">
                    <td className="px-3 py-2 font-semibold">{c.name}</td>
                    <td className="px-3 py-2">
                      <WaitingClass id={c.id} name={c.name} teachers={teachers} />
                    </td>
                    <td className="px-3 py-2">{c.periods}</td>
                    <td className="px-3 py-2">0</td>
                    <td className="px-3 py-2">{meetsText(c)}</td>
                  </tr>
                ))}
                {classes.map((c) => (
                  <tr key={c.id} data-testid="year-class">
                    <td className="px-3 py-2 font-semibold wrap-anywhere">{c.name}</td>
                    <td className="px-3 py-2">{c.teacher}</td>
                    <td className="px-3 py-2">{periodsText(c.periods)}</td>
                    <td className="px-3 py-2 tabular-nums">{c.students}</td>
                    <td className="px-3 py-2">
                      {closed ? (
                        <span className="flex flex-wrap items-center gap-x-3">
                          {meetsText(c)}
                          <ReopenClass courseId={c.id} name={c.name} closed={c.closed} />
                        </span>
                      ) : (
                        <MeetsCell courseId={c.id} name={c.name} meets={c} closed={c.closed} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
