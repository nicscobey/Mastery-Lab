import { itemHref } from "@/app/ui/item-href";
import { LocalTime } from "@/app/ui/local-time";
import { GradesOverTime } from "@/app/ui/grade-graph";
import { MyGrades } from "@/app/ui/my-grades";
import { RichContent } from "@/app/ui/rich-content";
import type { MissedLeft } from "@/lib/after-score";
import { gradeTrack } from "@/lib/grades-over-time";
import { gradesOverTimePath, observedPath } from "@/lib/paths";
import { semesterOf } from "@/lib/semesters";
import type { StudentClassGrade } from "@/lib/student-class-grade";

/**
 * The Grades page, from the server: the teacher's notes are drawn and the
 * links worked out here, so the math and lab code they need isn't sent to
 * the browser.
 */
export function GradesPage({ g, student, courseId, missed, classes, observed = null }: { g: StudentClassGrade; student: string; courseId: string; missed: MissedLeft[]; /** All the student's classes, in the order that gives each its color on the graph. */ classes: { id: string; name: string }[]; observed?: { studentId: string; name: string } | null }) {
  const now = new Date();
  // A class that is over isn't among them, and has no graph.
  const place = classes.findIndex((c) => c.id === courseId);
  const line = place < 0 ? null : gradeTrack(courseId, classes[place].name, g, now.getTime());
  const earlier = g.term !== null && semesterOf(g.term) !== semesterOf(g.terms!.current);
  return (
    <>
      {/* On paper, whose grades these are and when. */}
      <p className="mb-3 hidden text-sm text-slate-900 print:block" data-testid="printed-for">
        <span className="font-semibold">{student}</span> · Grades on <LocalTime value={now.toISOString()} dateOnly />
      </p>
      <MyGrades
        // What the graph is worked out from stays here.
        g={{ ...g, past: null }}
        courseId={courseId}
        now={now.getTime()}
        observed={observed}
        missed={missed}
        graph={
          line && line.stretches.length > 0 && (
            <GradesOverTime
              single
              lines={[{ line, place }]}
              now={now.getTime()}
              start={earlier && line.semester?.second ? "year" : "semester"}
              more={
                classes.length < 2
                  ? undefined
                  : observed
                    ? { href: observedPath(observed.studentId, "grades"), label: `See all of ${observed.name}’s classes on one graph` }
                    : { href: gradesOverTimePath(courseId), label: "See all my classes on one graph" }
              }
            />
          )
        }
        // Work from a period they've left can't be opened, and an observer opens none.
        links={observed ? {} : Object.fromEntries(g.items.filter((i) => g.periodIds.includes(i.periodId)).map((i) => [i.itemId, itemHref(i)]))}
        notes={Object.fromEntries(g.items.filter((i) => i.note).map((i) => [i.itemId, <RichContent key={i.itemId} html={i.note} level="short" />]))}
      />
    </>
  );
}
