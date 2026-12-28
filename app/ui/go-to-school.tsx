"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { chooseSchool } from "@/lib/school-actions";

/** Changes to one of their schools and opens a page there. A full page load: nothing from the other school stays behind. */
export function GoToSchool({ schoolId, name, to }: { schoolId: string; name: string; to: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        className="btn btn-main mt-6"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            const r = await chooseSchool(schoolId).catch(() => ({ error: "That didn’t work. Check your connection, then try again." }));
            if (r.error) setError(r.error);
            else window.location.assign(to);
          })
        }
      >
        {pending ? "Opening…" : `Go to ${name}`}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-800">
          {error}
        </p>
      )}
    </>
  );
}
