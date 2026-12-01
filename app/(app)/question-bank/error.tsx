"use client";

import Link from "next/link";

export default function QuestionBankError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-xl font-semibold text-slate-900">That didn&rsquo;t work</h1>
      <p className="mt-2 text-slate-600">This page couldn&rsquo;t be loaded. Please try again.</p>
      <div className="mt-6 flex justify-center gap-4 text-sm font-medium">
        <button type="button" onClick={() => retry()} className="text-indigo-700 hover:text-indigo-800">
          Try again
        </button>
        <Link href="/question-bank" className="text-slate-600 hover:text-slate-900">
          Back to Question Bank
        </Link>
      </div>
    </main>
  );
}
