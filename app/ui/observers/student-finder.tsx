"use client";

import { useEffect, useRef, useState } from "react";
import { findStudents } from "@/lib/observers-actions";
import type { OfficeStudent } from "@/lib/observers";

/** Finds a student by name or school email. The arrow keys move through what's found; Enter picks. */
export function StudentFinder({ id, without, onPick, label, autoFocus = false }: { id: string; /** Already picked. */ without: string[]; onPick: (s: OfficeStudent) => void; /** Said when no <label> points at it. */ label?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: OfficeStudent[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const latest = useRef("");
  const typed = q.trim();

  useEffect(() => {
    latest.current = typed;
    if (!typed) return;
    const t = setTimeout(async () => {
      const r = await findStudents(typed).catch(() => ({ error: "Couldn’t search. Check your connection and try again.", students: undefined }));
      if (latest.current !== typed) return;
      setError(r.error ?? null);
      setAt(0);
      if (r.students) setFound({ q: typed, list: r.students });
    }, 200);
    return () => clearTimeout(t);
  }, [typed]);

  const list = typed && found ? found.list.filter((s) => !without.includes(s.id)) : [];
  const pick = (s: OfficeStudent) => {
    onPick(s);
    setQ("");
    setFound(null);
  };
  return (
    <div>
      <input
        id={id}
        type="search"
        role="combobox"
        autoComplete="off"
        autoFocus={autoFocus}
        aria-label={label}
        aria-expanded={list.length > 0}
        aria-controls={`${id}-found`}
        aria-activedescendant={list[at] ? `${id}-${list[at].id}` : undefined}
        placeholder="Type a student’s name"
        className="box-input w-full px-3"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (list.length) setAt((n) => (n + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length);
          } else if (e.key === "Enter") {
            // Never sends the form around it.
            e.preventDefault();
            if (list[at] && found?.q === typed) pick(list[at]);
          } else if (e.key === "Escape" && q) {
            e.preventDefault();
            setQ("");
          }
        }}
      />
      <ul id={`${id}-found`} role="listbox" aria-label="Students found" className={list.length > 0 ? "mt-1 divide-y divide-slate-200 overflow-hidden rounded-lg border border-itemline text-sm" : "hidden"}>
        {list.map((s, i) => (
          <li
            key={s.id}
            id={`${id}-${s.id}`}
            role="option"
            aria-selected={i === at}
            className={`flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-x-4 px-3 py-1.5 ${i === at ? "bg-slate-100" : "bg-white hover:bg-slate-50"}`}
            onClick={() => pick(s)}
          >
            <span className="font-semibold">{s.name}</span>
            <span className="min-w-0 text-slate-600 wrap-anywhere">{s.email ?? "No email checked yet"}</span>
          </li>
        ))}
      </ul>
      <p role="status" className="mt-1 text-sm text-slate-600 empty:hidden">
        {error ?? (typed && found?.q === typed && list.length === 0 ? (found.list.length > 0 ? "Already picked." : "No student with that name.") : null)}
      </p>
    </div>
  );
}
