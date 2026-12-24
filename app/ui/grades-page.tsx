import { itemHref } from "@/app/ui/item-href";
import { MyGrades } from "@/app/ui/my-grades";
import { RichContent } from "@/app/ui/rich-content";
import type { StudentClassGrade } from "@/lib/student-class-grade";

/**
 * The Grades page, from the server: the teacher's notes are drawn and the
 * links worked out here, so the math and lab code they need isn't sent to
 * the browser.
 */
export function GradesPage({ g, courseId, observed = null }: { g: StudentClassGrade; courseId: string; observed?: { studentId: string; name: string } | null }) {
  return (
    <MyGrades
      g={g}
      courseId={courseId}
      now={new Date().getTime()}
      observed={observed}
      // Work from a period they've left can't be opened, and an observer opens none.
      links={observed ? {} : Object.fromEntries(g.items.filter((i) => g.periodIds.includes(i.periodId)).map((i) => [i.itemId, itemHref(i)]))}
      notes={Object.fromEntries(g.items.filter((i) => i.note).map((i) => [i.itemId, <RichContent key={i.itemId} html={i.note} level="short" />]))}
    />
  );
}
