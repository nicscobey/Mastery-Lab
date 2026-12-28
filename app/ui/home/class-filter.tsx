"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "@/app/ui/use-transition";

/** Picks one class's part of a page: "?class=". */
export function ClassFilter({ path, classes, selected }: { path: string; classes: { id: string; name: string }[]; selected: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (classes.length < 2) return null;
  return (
    <select
      aria-label="Class"
      className="box-input w-full sm:w-72"
      value={selected ?? ""}
      aria-busy={pending}
      onChange={(e) => {
        const id = e.target.value;
        start(() => router.replace(id ? `${path}?class=${id}` : path, { scroll: false }));
      }}
      data-testid="class-filter"
    >
      <option value="">All my classes</option>
      {classes.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}
