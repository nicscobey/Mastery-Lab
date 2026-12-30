"use client";

import Link from "next/link";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { openHelp, useHasHelp } from "@/app/ui/help/open-help";
import { PageTop } from "@/app/ui/page-top";
import { UnlockMac } from "@/app/ui/test-lock";

/**
 * What a page shows when it can't be drawn, or a change on it failed in a way
 * nothing caught: what happened, what to try, and a way out.
 */
export function PageTrouble({ retry, back }: { retry: () => void; back: { href: string; label: string } }) {
  const hasHelp = useHasHelp();
  return (
    <main className="mx-auto max-w-xl px-4 pb-16 sm:px-6" role="alert" data-testid="page-trouble">
      <UnlockMac />
      <PageTop>
        <h1 className="page-title">This page didn&rsquo;t load</h1>
      </PageTop>
      <p className="text-slate-600">Check your connection, then try again. If you were saving something, check that it&rsquo;s there.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={() => retry()} className={primaryButtonClass}>
          Try again
        </button>
        <Link href={back.href} className={secondaryButtonClass}>
          {back.label}
        </Link>
        {hasHelp && (
          <button type="button" onClick={() => openHelp("broken")} className={secondaryButtonClass}>
            Tell us what happened
          </button>
        )}
      </div>
    </main>
  );
}
