import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { MySkills, TestStudy } from "@/app/ui/my-skills";
import { StudentClassGone, StudentClassHeader } from "@/app/ui/student-class";
import { requireUser } from "@/lib/auth";
import { findTeacherClass } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { classMaterialsPath } from "@/lib/paths";
import { getTestStudy } from "@/lib/student-home-data";
import { getStudentCourses, resolveStudentClass } from "@/lib/student-pages-data";

export const metadata: Metadata = {
  title: "My skills",
};

// A student's skills in one class ("Student — My skills",
// docs/redesign-phase-6-plan.md §3). Teachers see skills on the Units tab.
export default function MySkillsPage({ params, searchParams }: PageProps<"/classes/[id]/skills">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>{Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Skills id={id} test={typeof query.test === "string" ? query.test : null} />
        ))}</Suspense>
    </main>
  );
}

async function Skills({ id, test }: { id: string; test: string | null }) {
  const user = await requireUser();
  if (user.isTeacher) {
    const found = await findTeacherClass(id);
    if (found?.kind === "course") redirect(classMaterialsPath(id, { kind: "skills" }));
    if (found?.kind === "period") redirect(classMaterialsPath(found.courseId, { kind: "skills" }));
  }
  const found = await resolveStudentClass(user.id, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(`/classes/${found.courseId}/skills`);
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  const course = (await getStudentCourses(user.id)).find((c) => c.id === id);
  if (!course) notFound();
  // From Home's "Study N skills": the test's skills first (an unknown test is ignored).
  const study = test && isUuid(test) ? await getTestStudy(id, test) : null;
  return (
    <>
      <StudentClassHeader course={course} tab="skills" />
      {study && <TestStudy course={course} study={study} />}
      <MySkills course={course} />
    </>
  );
}
