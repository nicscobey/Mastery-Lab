"use client";

import Link from "next/link";

/**
 * What a page shows when it can't be drawn, or a change on it failed in a way
 * nothing caught: what happened, what to try, and a way out.
 */
export function PageTrouble({ retry, back }: { retry: () => void; back: { href: string; label: string } }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6" role="alert" data-testid="page-trouble">
      <h1 className="text-xl font-semibold text-slate-900">This page didn&rsquo;t load</h1>
      <p className="mt-2 text-slate-600">Check your connection, then try again. If you were saving something, check that it&rsquo;s there.</p>
      <div className="mt-6 flex justify-center gap-4 text-sm font-medium">
        <button type="button" onClick={() => retry()} className="text-brand-700 hover:text-brand-800">
          Try again
        </button>
        <Link href={back.href} className="text-slate-600 hover:text-slate-900">
          {back.label}
        </Link>
      </div>
    </main>
  );
}
