import Link from "next/link";
import { GuidedTour } from "@/app/ui/guided-tour";
import { JoinClassForm } from "@/app/ui/join-class-form";
import { LocalTime } from "@/app/ui/local-time";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { StudentHomeDue } from "@/app/ui/student-home-due";
import { assignmentAction, workLine } from "@/app/ui/student-work";
import { STUDENT_HOME_TOUR } from "@/app/ui/tutorial-steps";
import { classColorHex } from "@/lib/student-home";
import { getStudentHome } from "@/lib/student-home-data";
import { skillsWord } from "@/lib/student-pages";
import { getContinue, getStudentCourses, type StudentCourse } from "@/lib/student-pages-data";
import { getCompletedTutorials } from "@/lib/tutorials";

// Home for students ("Student — Home", docs/redesign-phase-6-plan.md §1,
// reworked as "what's due next", docs/due-days-design.md §5). Rendered inside
// the dashboard's <Suspense> boundary.
export async function StudentHome({ userId, displayName }: { userId: string; displayName: string }) {
  const [courses, resume, tutorials] = await Promise.all([
    getStudentCourses(userId),
    getContinue(userId),
    getCompletedTutorials(),
  ]);
  const showTour = !tutorials.has("student_home");
  const steps = STUDENT_HOME_TOUR.filter((s) => s.target !== "continue" || resume);
  const home = await getStudentHome(userId, courses);
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;

  return (
    <>
      <GuidedTour key={`student_home:${showTour}`} tourKey="student_home" steps={steps} show={showTour} />
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Hi, {firstName}</h1>
      <StudentHomeDue data={home}>
        {resume ? (
          <section
            data-tour="continue"
            data-testid="continue"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-brand-200 bg-brand-50 px-5 py-4"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-brand-700 uppercase">Continue</p>
              <p className="mt-1 font-semibold text-slate-900">Pick up where you left off: {resume.title}</p>
              <p className="mt-0.5 text-sm text-slate-600">
                {resume.className} · {resume.kind === "lab" ? "Lab · " : resume.kind === "video" ? "Video · " : resume.kind === "handin" ? "Hand-in · " : ""}
                {workLine(resume)}
                {resume.dueAt && (
                  <>
                    {" "}
                    · due <LocalTime value={resume.dueAt} monthDay />
                  </>
                )}
              </p>
            </div>
            <Link href={assignmentAction(resume).href} className={primaryButtonClass}>
              Resume
            </Link>
          </section>
        ) : null}
      </StudentHomeDue>

      <div className="mt-8 space-y-8">
        <section data-tour="my-classes">
          <h2 className="text-base font-semibold text-slate-900">My classes</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => (
              <ClassCard key={c.id} course={c} />
            ))}
            <div data-tour="join-class" className="rounded-xl border-2 border-dashed border-slate-300 bg-white/60 p-5">
              <h3 className="font-semibold text-slate-900">Join a class</h3>
              <p className="mt-1 mb-3 text-sm text-slate-600">Enter the 8-character code from your teacher.</p>
              <JoinClassForm />
            </div>
          </div>
          <p className="mt-4 text-sm text-slate-500">
            Are you a teacher?{" "}
            <Link href="/invite" className="font-medium text-brand-700 hover:text-brand-800">
              Redeem a teacher invitation
            </Link>
            {courses.length === 0 && (
              <>
                {" "}
                · A parent or guardian?{" "}
                <Link href="/family" className="font-medium text-brand-700 hover:text-brand-800" data-testid="parent-way-in">
                  Enter a family code
                </Link>
              </>
            )}
          </p>
        </section>
      </div>
    </>
  );
}

// The current unit's skills, or the whole class's when no unit is current.
function ClassCard({ course }: { course: StudentCourse }) {
  const current = course.units.find((u) => u.id === course.currentUnitId) ?? null;
  const counted = current ? course.skills.filter((s) => s.unitId === current.id) : course.skills;
  const proficient = counted.filter((s) => s.state === "proficient").length;
  return (
    <Link
      href={`/classes/${course.id}`}
      className="block rounded-xl border border-slate-300 bg-white p-5 shadow-xs hover:border-brand-300"
      data-testid="student-class-card"
    >
      <p className="flex items-center gap-2 font-semibold text-slate-900">
        <span
          aria-hidden="true"
          className="inline-block size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: classColorHex(course.color) }}
          data-testid="class-color"
          data-color={course.color}
        />
        {course.name}
      </p>
      <p className="mt-0.5 text-sm text-slate-500">
        {[course.periodLabel, current?.title].filter(Boolean).join(" · ") || " "}
      </p>
      <p className="mt-4 text-sm text-slate-700">
        {counted.length === 0 ? (
          course.assignments.some((a) => !current || a.unitId === current.id) ? (
            current ? "No skills to practice in this unit" : "No skills to practice yet"
          ) : current ? (
            "Nothing assigned in this unit yet"
          ) : (
            "No skills assigned yet"
          )
        ) : (
          <>
            Proficient in{" "}
            <span className="font-semibold">
              {proficient} of {counted.length}
            </span>{" "}
            {skillsWord(counted.length)} {current ? "in this unit" : "in this class"}
          </>
        )}
      </p>
    </Link>
  );
}
