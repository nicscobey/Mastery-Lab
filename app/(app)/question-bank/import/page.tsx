import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CanvasImport } from "@/app/ui/canvas-import";
import { requireTeacher } from "@/lib/auth";
import { getObjectives } from "@/lib/question-bank";

export const metadata: Metadata = {
  title: "Import from Canvas",
};

export default function ImportPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Link href="/question-bank" className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; Question Bank
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">Import from Canvas</h1>
      <p className="mt-2 text-slate-600">
        Bring in multiple-choice and true/false questions from a Canvas New Quizzes export. Other
        question types, and questions with images or equations, are listed and skipped.
      </p>
      <div className="mt-6">
        <Suspense fallback={<div className="h-40 rounded-xl border border-slate-200 bg-white" />}>
          <Importer />
        </Suspense>
      </div>
    </main>
  );
}

async function Importer() {
  const user = await requireTeacher();
  const objectives = (await getObjectives(user.id))
    .filter((o) => !o.archived)
    .map((o) => ({ id: o.id, label: o.code ? `${o.code} · ${o.title}` : o.title }));
  return <CanvasImport objectives={objectives} />;
}
