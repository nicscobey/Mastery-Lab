import { itemHref } from "@/app/ui/item-href";
import { LocalTime } from "@/app/ui/local-time";
import { MyGrades } from "@/app/ui/my-grades";
import { RichContent } from "@/app/ui/rich-content";
import type { MissedLeft } from "@/lib/after-score";
import type { StudentClassGrade } from "@/lib/student-class-grade";

/**
 * The Grades page, from the server: the teacher's notes are drawn and the
 * links worked out here, so the math and lab code they need isn't sent to
 * the browser.
 */
export function GradesPage({ g, student, courseId, missed, observed = null }: { g: StudentClassGrade; student: string; courseId: string; missed: MissedLeft[]; observed?: { studentId: string; name: string } | null }) {
  const now = new Date();
  return (
    <>
      {/* On paper, whose grades these are and when. */}
      <p className="mb-3 hidden text-sm text-slate-900 print:block" data-testid="printed-for">
        <span className="font-semibold">{student}</span> · Grades on <LocalTime value={now.toISOString()} dateOnly />
      </p>
      <MyGrades
        g={g}
        courseId={courseId}
        now={now.getTime()}
        observed={observed}
        missed={missed}
        // Work from a period they've left can't be opened, and an observer opens none.
        links={observed ? {} : Object.fromEntries(g.items.filter((i) => g.periodIds.includes(i.periodId)).map((i) => [i.itemId, itemHref(i)]))}
        notes={Object.fromEntries(g.items.filter((i) => i.note).map((i) => [i.itemId, <RichContent key={i.itemId} html={i.note} level="short" />]))}
      />
    </>
  );
}
