import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { CreateClassForm } from "@/app/ui/create-class-form";
import { requireTeacher } from "@/lib/auth";

export const metadata: Metadata = {
  title: "New class",
};

export default function NewClassPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New class</h1>
      <p className="mt-2 text-slate-600">
        A join code is created with the class. You can turn it off or replace it
        at any time.
      </p>
      <Suspense fallback={<div className="mt-6 h-72 rounded-xl border border-slate-200 bg-white" />}>
        <TeacherForm />
      </Suspense>
    </main>
  );
}

// Students are sent back to the dashboard; create_class also checks the role.
async function TeacherForm() {
  await requireTeacher();
  return (
    <Card className="mt-6 p-6">
      <CreateClassForm />
    </Card>
  );
}
