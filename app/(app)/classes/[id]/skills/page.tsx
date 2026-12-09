import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { MySkills } from "@/app/ui/my-skills";
import { StudentClassGone, StudentClassHeader } from "@/app/ui/student-class";
import { requireUser } from "@/lib/auth";
import { findTeacherClass } from "@/lib/class-content";
import { classUnitsPath } from "@/lib/paths";
import { getStudentCourses, resolveStudentClass } from "@/lib/student-pages-data";

export const metadata: Metadata = {
  title: "My skills",
};

// A student's skills in one class ("Student — My skills",
// docs/redesign-phase-6-plan.md §3). Teachers see skills on the Units tab.
export default function MySkillsPage({ params }: PageProps<"/classes/[id]/skills">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>{params.then(({ id }) => <Skills id={id} />)}</Suspense>
    </main>
  );
}

async function Skills({ id }: { id: string }) {
  const user = await requireUser();
  if (user.isTeacher) {
    const found = await findTeacherClass(user.id, id);
    if (found?.kind === "course") redirect(classUnitsPath(id, "skills"));
    if (found?.kind === "period") redirect(classUnitsPath(found.courseId, "skills"));
  }
  const found = await resolveStudentClass(user.id, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(`/classes/${found.courseId}/skills`);
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  const course = (await getStudentCourses(user.id)).find((c) => c.id === id);
  if (!course) notFound();
  return (
    <>
      <StudentClassHeader course={course} tab="skills" />
      <MySkills course={course} />
    </>
  );
}
