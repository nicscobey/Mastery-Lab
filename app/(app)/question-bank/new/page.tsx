import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ObjectiveForm } from "@/app/ui/objective-form";
import { requireTeacher } from "@/lib/auth";

export const metadata: Metadata = {
  title: "New objective",
};

export default function NewObjectivePage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New objective</h1>
      <p className="mt-2 text-slate-600">
        A skill students should become proficient in. Proficiency is tracked
        separately for each objective.
      </p>
      <Suspense fallback={<div className="mt-6 h-80 rounded-xl border border-slate-200 bg-white" />}>
        <TeacherForm />
      </Suspense>
    </main>
  );
}

async function TeacherForm() {
  await requireTeacher();
  return (
    <Card className="mt-6 p-6">
      <ObjectiveForm />
    </Card>
  );
}
