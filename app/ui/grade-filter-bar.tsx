"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useOptimistic, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Caret } from "@/app/ui/caret";
import { inputClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { movedOn, onDarkPage } from "@/app/ui/menu";
import { LocalTime, useInBrowser } from "@/app/ui/local-time";
import { filterCount, KIND_FILTERS, NO_FILTERS, SORTS, STATUS_FILTERS, type GradeFilters } from "@/lib/grade-filters";
import { classGradesPath } from "@/lib/paths";

// The Grades page's filters: students, items, status, type, category and due
// dates, any number at once. Each change is a new address, so a reload and
// Export CSV show the same thing.

type Choice = { id: string; label: string };
type ListKey = "students" | "groups" | "items" | "status" | "kind" | "category";

export function GradeFilterBar({
  courseId,
  view,
  filters: saved,
  students,
  groups,
  items,
  categories,
  summary,
}: {
  courseId: string;
  view: { period: string | null; unit: string; all: boolean; semester: number | null };
  filters: GradeFilters;
  students: Choice[];
  /** Lists, tables and teams, and work only some were given. */
  groups: Choice[];
  items: Choice[];
  categories: Choice[];
  /** "3 of 29 students · 2 of 5 items", shown while a filter is on. */
  summary: string;
}) {
  const router = useRouter();
  const ready = useInBrowser();
  const [pending, start] = useTransition();
  // A check shows at once; the table follows.
  const [filters, show] = useOptimistic(saved);
  const set = (next: GradeFilters) =>
    start(() => {
      show(next);
      router.replace(classGradesPath(courseId, { ...view, filters: next }), { scroll: false });
    });
  const lists: { key: ListKey; label: string; choices: Choice[]; search?: string }[] = [
    { key: "students", label: "Students", choices: students, search: "Find a student" },
    ...(groups.length > 0 ? [{ key: "groups" as const, label: "Groups", choices: groups, search: "Find a group" }] : []),
    { key: "items", label: "Items", choices: items, search: "Find a practice, lesson, lab or assessment" },
    { key: "status", label: "Status", choices: STATUS_FILTERS },
    { key: "kind", label: "Type", choices: KIND_FILTERS },
    ...(categories.length > 0 ? [{ key: "category" as const, label: "Category", choices: categories }] : []),
  ];
  const sortedItem = items.find((i) => i.id === filters.sort?.item);
  const sorted = sortedItem && `${sortedItem.label}: ${SORTS.find((s) => s.id === filters.sort!.by)!.label.toLowerCase()}`;
  const toggle = (key: ListKey, id: string) => {
    const on = filters[key] as string[];
    set({ ...filters, [key]: on.includes(id) ? on.filter((x) => x !== id) : [...on, id] });
  };

  return (
    <div className="space-y-2" data-testid="grade-filters" aria-busy={pending}>
      <div role="group" aria-label="Filter grades" className="flex flex-wrap items-center gap-2">
        {lists.map((l) => (
          <Popup key={l.key} label={l.label} count={filters[l.key].length} disabled={!ready}>
            <Picker {...l} on={filters[l.key]} onToggle={(id) => toggle(l.key, id)} />
          </Popup>
        ))}
        <Popup label="Due dates" count={filters.dueFrom || filters.dueTo ? 1 : 0} disabled={!ready}>
          <DueDates from={filters.dueFrom} to={filters.dueTo} onChange={(due) => set({ ...filters, ...due })} />
        </Popup>
      </div>
      {(filterCount(filters) > 0 || sorted) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {lists.flatMap((l) =>
            l.choices
              .filter((c) => (filters[l.key] as string[]).includes(c.id))
              .map((c) => (
                <Chip key={`${l.key}:${c.id}`} name={c.label} onRemove={() => toggle(l.key, c.id)}>
                  {c.label}
                </Chip>
              )),
          )}
          {(filters.dueFrom || filters.dueTo) && (
            <Chip name="Due dates" onRemove={() => set({ ...filters, dueFrom: null, dueTo: null })}>
              Due {filters.dueFrom && <>from <LocalTime value={filters.dueFrom} monthDay /></>}
              {filters.dueFrom && filters.dueTo && " "}
              {filters.dueTo && <>to <LocalTime value={filters.dueTo} monthDay /></>}
            </Chip>
          )}
          {sorted && (
            <Chip name={`Sorted by ${sorted}`} remove="Go back to sorting by name" onRemove={() => set({ ...filters, sort: null })}>
              Sorted by {sorted}
            </Chip>
          )}
          {filterCount(filters) > 0 && <button type="button" onClick={() => set({ ...NO_FILTERS, sort: filters.sort })} className="min-h-9 font-semibold text-brand-700 underline">
            Clear filters
          </button>}
          <span role="status" className="text-slate-600">
            {pending ? "Updating…" : `Showing ${summary}`}
          </span>
        </div>
      )}
    </div>
  );
}

function Chip({ name, remove = `Remove filter: ${name}`, onRemove, children }: { name: string; remove?: string; onRemove: () => void; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-transparent bg-gray py-0.5 pr-1 pl-3 text-slate-900" data-testid="filter-chip">
      <span>{children}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={remove}
        className="inline-flex size-7 items-center justify-center rounded-full text-slate-600 hover:bg-white hover:text-slate-900 max-sm:size-9"
      >
        <span aria-hidden="true">×</span>
      </button>
    </span>
  );
}

/** A button that opens a small panel. Escape or a click outside closes it. */
function Popup({ label, count, disabled, children }: { label: string; count: number; disabled: boolean; children: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // On the page, not the box: in Safari a tick leaves nothing with the focus.
    const escape = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if (e.key !== "Escape" || (at !== document.body && !box.current?.contains(at))) return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div
      ref={box}
      className="sm:relative"
      onBlur={(e) => {
        // Tabbing out closes it, so two are never open at once.
        if (movedOn(e)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className={`${smallSecondaryButtonClass} gap-2 ${count > 0 ? "bg-gray" : ""}`}
      >
        {count > 0 ? `${label} (${count})` : label}
        <Caret open={open} />
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label={label}
          onClick={(e) => {
            // On a phone the panel comes up from the bottom: a tap on the dark page above it closes it.
            if (onDarkPage(e, e.currentTarget)) setOpen(false);
          }}
          className="menu menu-sheet paper absolute inset-x-4 z-40 mt-1 p-3 sm:inset-x-auto sm:left-0 sm:w-72"
        >
          {children}
        </div>
      )}
    </div>
  );
}

function Picker({ label, choices, search, on, onToggle }: { label: string; choices: Choice[]; search?: string; on: string[]; onToggle: (id: string) => void }) {
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const found = choices.filter((c) => c.label.toLowerCase().includes(wanted));
  return (
    <>
      {search && (
        <input
          type="search"
          autoFocus
          aria-label={search}
          placeholder={search}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${inputClass} mt-0 mb-2`}
        />
      )}
      <ul className="max-h-64 overflow-y-auto" aria-label={label}>
        {found.map((c) => (
          <li key={c.id}>
            <label className="menu-item cursor-pointer gap-2.5 px-2">
              <input type="checkbox" checked={on.includes(c.id)} onChange={() => onToggle(c.id)} />
              <span className="min-w-0">{c.label}</span>
            </label>
          </li>
        ))}
        {found.length === 0 && <li className="px-2 py-1.5 text-sm text-slate-600">{wanted ? `Nothing matches “${text.trim()}”.` : "Nothing to pick yet."}</li>}
      </ul>
    </>
  );
}

/** A day where the teacher is, as an instant: its start, or its last moment. */
const instant = (day: string, end: boolean) => {
  const at = day ? new Date(`${day}T${end ? "23:59:59.999" : "00:00:00"}`) : null;
  return at && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
};
const dayOf = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function DueDates({ from, to, onChange }: { from: string | null; to: string | null; onChange: (due: { dueFrom: string | null; dueTo: string | null }) => void }) {
  const id = useId();
  // What's typed; a date counts once it's whole (a year half typed is year 2).
  const [text, setText] = useState({ from: dayOf(from), to: dayOf(to) });
  const change = (next: typeof text) => {
    setText(next);
    if ([next.from, next.to].some((d) => d && d < "2000")) return;
    onChange({ dueFrom: instant(next.from, false), dueTo: instant(next.to, true) });
  };
  const backwards = text.from !== "" && text.to !== "" && text.from > text.to;
  return (
    <div className="space-y-3 text-sm">
      {(["from", "to"] as const).map((k) => (
        <div key={k}>
          <label htmlFor={`${id}-${k}`} className="font-medium text-slate-700">
            {k === "from" ? "Due on or after" : "Due on or before"}
          </label>
          <input id={`${id}-${k}`} type="date" value={text[k]} onChange={(e) => change({ ...text, [k]: e.target.value })} className={inputClass} />
        </div>
      ))}
      {backwards && (
        <p role="alert" className="text-red-700">
          The first date is after the second, so nothing matches. Swap them.
        </p>
      )}
      <p className="text-slate-600">Assessments use the day they close. Work with no due date is hidden.</p>
    </div>
  );
}
