import type { Metadata } from "next";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ReviewForm } from "@/app/ui/review-form";
import { requireTeacher } from "@/lib/auth";

export const metadata: Metadata = {
  title: "New review",
};

export default function NewReviewPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">New review</h1>
      <p className="mt-2 text-slate-600">Next you&rsquo;ll choose its learning objectives.</p>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        <TeacherForm />
      </Suspense>
    </main>
  );
}

// Students are sent back to the dashboard; create_review also checks the role.
async function TeacherForm() {
  await requireTeacher();
  return (
    <Card className="mt-6 p-6">
      <ReviewForm />
    </Card>
  );
}
