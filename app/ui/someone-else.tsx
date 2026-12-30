"use client";

import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";

/** What a page says when the check of who is signed in refuses (lib/whose-page.ts). */
export function SomeoneElse({ so, then, mine, own, onTryAgain, testId = "someone-else" }: { /** "what’s typed here isn’t being saved" */ so: string; /** What to do once signed in again: "press Try again". */ then: string; /** "handout" */ mine: string; /** Where their own is, when loading this page again wouldn't show it. */ own?: string; onTryAgain?: () => void; testId?: string }) {
  return (
    <Message kind="warn" role="alert" testId={testId}>
      <p className="font-semibold">Someone else is signed in now, so {so}.</p>
      <p className="mt-1">
        Is this yours? Sign in as yourself in another tab, then {then}. If it isn’t yours, open your own {mine}.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {onTryAgain && (
          <button type="button" className={smallSecondaryButtonClass} onClick={onTryAgain}>
            Try again
          </button>
        )}
        <button type="button" className={smallSecondaryButtonClass} onClick={() => (own ? location.assign(own) : location.reload())}>
          Open my own {mine}
        </button>
      </div>
    </Message>
  );
}
