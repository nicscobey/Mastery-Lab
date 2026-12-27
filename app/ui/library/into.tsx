"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import type { LibraryClass } from "@/lib/library/place";
import { classMaterialsPath, classUnitsPath } from "@/lib/paths";

// Arriving from a class: the library remembers where things go, in the
// address (?class=…&unit=…), so Add needs no questions.

export type Into = { cls: LibraryClass; unitId: string | null; from: "units" | "materials" };

/** The class and unit in the address, or null: not from a class, or not one things can be added to. */
export function useInto(classes: LibraryClass[]): Into | null {
  const params = useSearchParams();
  const cls = classes.find((c) => c.id === params.get("class"));
  if (!cls) return null;
  const asked = params.get("unit");
  // No unit asked for, or one that's gone: the one being taught.
  const unitId = asked === "none" ? null : (cls.units.find((u) => u.id === asked)?.id ?? cls.units.find((u) => u.id === cls.currentUnitId)?.id ?? null);
  return { cls, unitId, from: params.get("from") === "materials" ? "materials" : "units" };
}

/** Changes the address without leaving the page. `step`: Back undoes it. */
export function changeAddress(next: Record<string, string | null>, step = false) {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(next)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const query = params.toString();
  const address = query ? `?${query}` : window.location.pathname;
  // null, not history.state: Next then takes the new address into its router (as on Units).
  if (step) window.history.pushState(null, "", address);
  else window.history.replaceState(null, "", address);
}

export function IntoBar({ into }: { into: Into }) {
  const { cls, unitId, from } = into;
  return (
    <div className="panel mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5" data-testid="library-into">
      <p>
        Adding to <b className="text-navy">{cls.name}</b>
      </p>
      <label className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900 max-sm:w-full">
        Unit
        <select value={unitId ?? "none"} onChange={(e) => changeAddress({ unit: e.target.value })} className="box-input min-w-0 px-2 font-normal max-sm:flex-1 sm:max-w-80">
          {cls.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.title}
            </option>
          ))}
          <option value="none">No unit. Keep it in Materials</option>
        </select>
      </label>
      <Link href={from === "materials" ? classMaterialsPath(cls.id) : classUnitsPath(cls.id)} className={`${secondaryButtonClass} sm:ml-auto`}>
        Done, back to the class
      </Link>
    </div>
  );
}
