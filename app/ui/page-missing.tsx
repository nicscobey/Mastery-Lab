import Link from "next/link";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { PageTop } from "@/app/ui/page-top";
import { UnlockMac } from "@/app/ui/test-lock";

/** A page that isn't there, or isn't this person's (never says which). */
export function PageMissing() {
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 sm:px-6">
      <UnlockMac />
      <PageTop>
        <h1 className="page-title" data-no-name>This page could not be found</h1>
      </PageTop>
      <p className="text-slate-600">The link may be old, or it may be for a different account.</p>
      <Link href="/" className={`${primaryButtonClass} mt-6`}>
        Back to Home
      </Link>
    </main>
  );
}
