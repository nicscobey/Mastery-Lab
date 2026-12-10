import Link from "next/link";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { getCalendarAttention } from "@/lib/school-calendar-data";

const PAGE = "/profile/school-calendar";

/**
 * Needs attention on the teacher's Home (docs/due-days-design.md §2.2, §2.7,
 * §3.5): due times a calendar change would move, new kinds of day without
 * times, a sync failing for 3 days, two day events on one date. Nothing when
 * the school calendar needs nothing.
 */
export async function SchoolCalendarAttention({ teacherId }: { teacherId: string }) {
  const a = await getCalendarAttention(teacherId);
  if (!a) return null;
  const lines: { key: string; text: React.ReactNode; tone: "red" | "amber" }[] = [];
  if (a.moves > 0) {
    lines.push({
      key: "moves",
      tone: "red",
      text: (
        <>
          {a.pendingSince ? "The school calendar changed" : "Calendar changes"}: {a.moves} due {a.moves === 1 ? "time" : "times"} would move. Decide on the
          School calendar page.
        </>
      ),
    });
  }
  for (const title of a.newDayTypes) {
    lines.push({ key: `new:${title}`, tone: "amber", text: <>New kind of day: {title}. Set its times.</> });
  }
  if (a.failingSince) {
    lines.push({
      key: "sync",
      tone: "amber",
      text: (
        <>
          Your school calendar hasn&apos;t synced since <LocalTime value={a.failingSince} monthDay />.
        </>
      ),
    });
  }
  if (a.doubleDays > 0) {
    lines.push({ key: "double", tone: "amber", text: <>{a.doubleDays === 1 ? "A date has" : `${a.doubleDays} dates have`} two day events in the school calendar.</> });
  }
  return (
    <Card className="mt-8" title="School calendar" description="Needs attention before due times can follow your school's days.">
      <ul className="divide-y divide-slate-100" data-testid="calendar-attention">
        {lines.map((l) => (
          <li key={l.key}>
            <Link href={PAGE} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50">
              <span className={l.tone === "red" ? "text-red-700" : "text-amber-800"}>{l.text}</span>
              <span className="shrink-0 font-medium text-brand-700">School calendar →</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
