import Link from "next/link";

/** A page that isn't there, or isn't this person's (never says which). */
export function PageMissing() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-xl font-semibold text-slate-900">This page could not be found</h1>
      <p className="mt-2 text-slate-600">The link may be old, or it may be for a different account.</p>
      <Link href="/" className="mt-6 inline-block text-sm font-medium text-brand-700 hover:text-brand-800">
        Back to Home
      </Link>
    </main>
  );
}
