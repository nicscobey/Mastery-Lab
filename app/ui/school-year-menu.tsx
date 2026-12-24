"use client";

import { useRouter } from "next/navigation";
import { useId } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { classUnitsPath } from "@/lib/paths";

/** The same class in another year. */
export function SchoolYearMenu({ current, classes }: { current: string; classes: { id: string; label: string }[] }) {
  const id = useId();
  const router = useRouter();
  const ready = useInBrowser();
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={id} className="font-semibold whitespace-nowrap">
        School year
      </label>
      <select id={id} className={`${inputClass.replace("mt-1 ", "")} w-auto`} disabled={!ready} value={current} onChange={(e) => router.push(classUnitsPath(e.target.value))}>
        {classes.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}
