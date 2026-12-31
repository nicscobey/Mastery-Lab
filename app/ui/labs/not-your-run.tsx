"use client";

import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Message } from "@/app/ui/message";
import { SomeoneElse } from "@/app/ui/someone-else";

/** Shown when the check of who is signed in refuses a lab or lesson (?for=, labRunHref). `own`: its page. `who`: a teacher or an observer has none of their own to go on with. */
export function NotYourRun({ what, own, who }: { what: "lab" | "lesson"; own: string; who: "student" | "staff" | "observer" }) {
  return (
    <div className="mx-auto mt-16 w-full max-w-lg">
      {who === "student" ? (
        <SomeoneElse so={`this ${what} didn’t open`} then="press Try again" mine={what} own={own} onTryAgain={() => location.reload()} />
      ) : (
        <Message kind="info" role="status" testId="student-link">
          <p className="font-semibold">This link is a student’s own, so this {what} opens only for them.</p>
          {who === "staff" && <p className="mt-1">You can look at the {what} from its page.</p>}
          <button type="button" className={`${smallSecondaryButtonClass} mt-2`} onClick={() => location.assign(who === "staff" ? own : "/")}>
            {who === "staff" ? `Open the ${what}’s page` : "Go to Home"}
          </button>
        </Message>
      )}
    </div>
  );
}
