import Link from "next/link";
import { smallPrimaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { DismissNewClasses } from "@/app/ui/home/dismiss-new-classes";
import { HomePanel } from "@/app/ui/home/panels";
import { getClassYears } from "@/lib/class-copy-data";
import { getTeacherCourses } from "@/lib/classes";
import { getHomeDismissals } from "@/lib/home-dismissals";
import { classLine, finishedOn } from "@/lib/my-classes";
import { periodsSentence } from "@/lib/class-units";
import { classUnitsPath, copyInPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

/** "You have 3 new classes": this year's and next year's classes with nothing in them (docs/school-years-design.md §5). */
export async function NewClasses({ userId }: { userId: string }) {
  const [years, courses, dismissed] = await Promise.all([getClassYears(), getTeacherCourses(userId), getHomeDismissals()]);
  const fresh = courses.filter(
    (c) => years.empty.includes(c.id) && !c.archived && !c.closedAt && c.schoolYear >= years.current && !finishedOn(c, years) && !dismissed.some((d) => d.kind === "newclass" && d.key === c.id),
  );
  if (fresh.length === 0) return null;
  const canCopy = courses.some((c) => !years.empty.includes(c.id));
  const oneYear = new Set(fresh.map((c) => c.schoolYear)).size === 1;
  return (
    <div className="mb-4">
      <HomePanel
        title={`You have ${fresh.length === 1 ? "a new class" : `${fresh.length} new classes`}${oneYear ? ` for ${formatSchoolYear(fresh[0].schoolYear)}` : ""}`}
        action={<DismissNewClasses ids={fresh.map((c) => c.id)} />}
        testId="new-classes-card"
      >
        <p className="border-b border-slate-300 px-4 py-2.5 text-sm">
          Your school added {fresh.length === 1 ? "it. It’s empty" : "them. They’re empty"}, {canCopy ? "so you can copy in a class you taught before." : "so you can start filling it."}
        </p>
        <ul className="divide-y divide-slate-300 text-sm">
          {fresh.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <div>
                <p className="text-base font-bold text-navy">{c.name}</p>
                <p>
                  {classLine(c, years, c.schoolYear === years.current ? "now" : "ahead", periodsSentence(c.periods.filter((p) => !p.archived).map((p) => p.label)))}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canCopy && (
                  <Link href={copyInPath(c.id)} className={smallPrimaryButtonClass} aria-label={`Copy a past class into ${c.name}`}>
                    Copy in a past class
                  </Link>
                )}
                <Link href={classUnitsPath(c.id)} className={smallSecondaryButtonClass} aria-label={`Open ${c.name}`}>
                  Open
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </HomePanel>
    </div>
  );
}
