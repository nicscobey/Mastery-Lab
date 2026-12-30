"use client";

import { SomeoneElse } from "@/app/ui/someone-else";

/** Shown when the check of who is signed in refuses a lab or lesson (?for=, labRunHref). `own`: its page. */
export function NotYourRun({ what, own }: { what: "lab" | "lesson"; own: string }) {
  return (
    <div className="mx-auto mt-16 w-full max-w-lg">
      <SomeoneElse so={`this ${what} didn’t open`} then="press Try again" mine={what} own={own} onTryAgain={() => location.reload()} />
    </div>
  );
}
