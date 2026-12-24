"use client";

import { useState, useTransition } from "react";
import { askConfirm } from "@/app/ui/confirm";
import { inputClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { dropPlannedClass, givePlannedClass } from "@/lib/school-years-actions";
import type { Teacher } from "@/lib/school-years";

/** A class with no teacher yet: choosing one makes it, and the teacher sees it. */
export function WaitingClass({ id, name, teachers }: { id: string; name: string; teachers: Teacher[] }) {
  const ready = useInBrowser();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <select
        aria-label={`Add a teacher to ${name}`}
        className={`${inputClass.replace("mt-1 ", "")} w-auto!`}
        disabled={!ready || busy}
        value=""
        onChange={(e) => {
          const teacher = teachers.find((t) => t.id === e.target.value);
          if (teacher) start(async () => setError((await givePlannedClass(id, teacher.id)).error ?? null));
        }}
      >
        <option value="">No teacher yet. Add one…</option>
        {teachers.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="font-semibold text-navy underline disabled:opacity-60"
        disabled={!ready || busy}
        aria-label={`Remove ${name}`}
        onClick={async () => {
          if (await askConfirm({ message: `Remove ${name}? It has no teacher, students or work yet.`, action: "Remove" })) start(async () => setError((await dropPlannedClass(id)).error ?? null));
        }}
      >
        Remove
      </button>
      {error && (
        <span role="alert" className="text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
