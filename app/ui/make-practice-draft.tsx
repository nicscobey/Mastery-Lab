"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { classUnitsPath } from "@/lib/paths";
import { addPractice } from "@/lib/practice-page-actions";

// Makes the draft once the page is open in the browser (never on a prefetch
// or a server render), then the action opens it.
export function MakePracticeDraft({ courseId, unitId }: { courseId: string; unitId: string | null }) {
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void addPractice(courseId, unitId).then((r) => {
      if (r?.error) setError(r.error);
    });
  }, [courseId, unitId]);
  if (error) {
    return (
      <div role="alert" className="space-y-3">
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Couldn&rsquo;t make the practice: {error}</p>
        <Link href={classUnitsPath(courseId)} className={secondaryButtonClass}>
          Back to units
        </Link>
      </div>
    );
  }
  return (
    <p role="status" className="text-sm text-slate-600" data-testid="making-draft">
      Making a draft…
    </p>
  );
}
