import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { CreateCourseForm } from "@/app/ui/course-forms";
import { requireTeacher } from "@/lib/auth";
import { schoolYearFor } from "@/lib/school-year";

export const metadata: Metadata = {
  title: "New class",
};

export default function NewClassPage() {
  return (
    <main className="mx-auto max-w-xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <PageTop>
        <h1 className="page-title">New class</h1>
        <p className="mt-2 text-slate-600">
          A class is one course, like Honors Chemistry. Add a period for each group
          of students you teach it to; each period gets its own join code.
        </p>
      </PageTop>
      <Suspense fallback={<div className="mt-6 h-72 panel" />}>
        <TeacherForm />
      </Suspense>
    </main>
  );
}

// Students are sent back to the dashboard; create_course also checks the role.
async function TeacherForm() {
  await requireTeacher();
  return (
    <Card className="mt-6 p-6">
      <CreateCourseForm defaultYear={schoolYearFor(new Date())} />
    </Card>
  );
}
