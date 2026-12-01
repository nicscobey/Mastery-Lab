import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { requireTeacher } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Create review",
};

// Placeholder so the dashboard's primary action has a destination.
// The review builder is a later milestone.
export default function NewReviewPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        Create review
      </h1>
      <Suspense
        fallback={<div className="mt-6 h-32 rounded-xl border border-slate-200 bg-white" />}
      >
        <TeacherOnly />
      </Suspense>
    </main>
  );
}

// Students are sent back to the dashboard.
async function TeacherOnly() {
  await requireTeacher();
  return (
    <Card className="mt-6 p-6">
      <p className="text-slate-600">
        The review builder isn&rsquo;t available yet. Soon you&rsquo;ll be able
        to add learning objectives and questions here, then assign the review
        to your classes.
      </p>
      <Link
        href="/"
        className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:text-indigo-800"
      >
        &larr; Back to dashboard
      </Link>
    </Card>
  );
}
