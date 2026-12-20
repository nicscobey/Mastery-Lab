"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState, useTransition } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { AddVideoPanel } from "@/app/ui/add-video";
import { LabPicker } from "@/app/ui/lab-picker";
import { addAssessment } from "@/lib/assessment-actions";
import { newResource } from "@/lib/resource-actions";
import { LocalTime } from "@/app/ui/local-time";
import { matchesSearch, startsExpanded, stepAmong, type UnitState as Standing } from "@/lib/class-units";
import type { LabInfo } from "@/lib/labs/registry";
import { courseImportPath } from "@/lib/paths";
import {
  createUnit,
  deleteUnit,
  moveActivity,
  moveSkill,
  renameUnit,
  reorderUnits,
  setCurrentUnit,
  type UnitState,
} from "@/lib/unit-actions";

// The Units tab (docs/navigation-redesign-tech.md, phase 2): units in order,
// each with its practice and labs (one shared order, phase 7) and its skills.
// Things are moved by dragging, by ↑/↓, or with "Move to…"; every move is one
// RPC. Labs are added from the STEMwise catalog with the lab picker; tests
// (phase 8) are made on their own page.

export type BoardActivity = {
  activityId: string;
  kind: "practice" | "lab" | "test" | "video" | "resource";
  /** A test's type, for its tag. */
  testKind?: "quiz" | "test";
  href: string;
  title: string;
  archived: boolean;
  badge: string | null;
  /** "3 skills" (practice), "From STEMwise · 40 min" (lab) or "30 min" (test). */
  detail: string;
  periods: string | null;
  due: { dueAt: string; varies: boolean; past: boolean } | null;
  /** Tests close rather than fall due. */
  closes?: boolean;
  /** More words "Search this class" looks in (a resource's text). */
  searchText?: string;
};

export type BoardSkill = {
  id: string;
  title: string;
  href: string;
  active: number;
  needed: number;
  shared: string | null;
  archived: boolean;
};

export type BoardSection = {
  /** Null = No unit. */
  id: string | null;
  title: string;
  state: Standing;
  summary: string;
  newPracticeHref: string;
  newSkillHref: string;
  activities: BoardActivity[];
  skills: BoardSkill[];
};

export type BoardFilter = "all" | "practice" | "labs" | "tests" | "videos" | "resources" | "skills";
type Filter = BoardFilter;
type Dragged = { kind: "activity" | "skill" | "unit"; id: string };

const NO_UNIT = "none";
const keyOf = (id: string | null) => id ?? NO_UNIT;

export function UnitsBoard({
  courseId,
  sections,
  newPracticeHref,
  newSkillHref,
  initialFilter = "all",
  catalog,
  subject,
  periods,
}: {
  courseId: string;
  /** Units in order, then No unit (always last). */
  sections: BoardSection[];
  newPracticeHref: string;
  newSkillHref: string;
  /** From ?show= (the old Reviews and Question Bank lists land on a filter). */
  initialFilter?: Filter;
  /** The STEMwise lab catalog, for the lab picker. */
  catalog: LabInfo[];
  /** The class's subject: the picker shows its labs first (decision 9). */
  subject: string;
  /** The class's live periods, for the picker's Assign now. */
  periods: { id: string; label: string }[];
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);
  // Archived practice and skills are hidden until asked for (phase 3 plan, decision 5).
  const [showArchived, setShowArchived] = useState(false);
  // Units the teacher opened or closed; the rest follow the rule (current and
  // No unit open; all open when no unit is current). Marking another unit
  // current starts over, so the new current unit opens and past ones close.
  const currentId = sections.find((s) => s.state === "current")?.id ?? null;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [expandedFor, setExpandedFor] = useState(currentId);
  if (expandedFor !== currentId) {
    setExpandedFor(currentId);
    setExpanded({});
  }
  const isOpen = (s: BoardSection) => expanded[keyOf(s.id)] ?? (s.id === null || startsExpanded(s.state));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dragged, setDraggedState] = useState<Dragged | null>(null);
  // Where a drop would land, for the line or outline: "row:<id>", "unit:<key>".
  const [over, setOver] = useState<string | null>(null);
  const setDragged = (d: Dragged | null) => {
    setDraggedState(d);
    if (!d) setOver(null);
  };
  const [creating, setCreating] = useState(false);
  // The lab picker, open for one unit (null = No unit).
  const [picking, setPicking] = useState<{ unitId: string | null; title: string } | null>(null);
  // The Add video panel, open for one unit (null = No unit).
  const [addingVideo, setAddingVideo] = useState<{ unitId: string | null; title: string } | null>(null);

  const units = sections.filter((s) => s.id !== null);
  const noUnit = sections.find((s) => s.id === null)!;
  const searching = query.trim() !== "";

  const run = (action: () => Promise<UnitState>) =>
    startTransition(async () => {
      const result = await action();
      setError(result?.error ?? null);
    });

  const moveTo = (kind: "activity" | "skill", id: string, unitId: string | null, position: number | null) =>
    run(() =>
      kind === "activity" ? moveActivity(courseId, id, unitId, position) : moveSkill(courseId, id, unitId, position),
    );

  const moveUnit = (unitId: string, beforeUnitId: string | null) => {
    const order = units.map((u) => u.id!).filter((id) => id !== unitId);
    const at = beforeUnitId ? order.indexOf(beforeUnitId) : order.length;
    order.splice(at < 0 ? order.length : at, 0, unitId);
    run(() => reorderUnits(courseId, order));
  };

  const listed = <T extends { archived: boolean; title: string; searchText?: string }>(items: T[]) =>
    items.filter((x) => (showArchived || !x.archived) && (matchesSearch(x.title, query) || (x.searchText !== undefined && searching && matchesSearch(x.searchText, query))));
  const kindShown = (a: BoardActivity) =>
    filter === "all" ||
    (filter === "practice" && a.kind === "practice") ||
    (filter === "labs" && a.kind === "lab") ||
    (filter === "tests" && a.kind === "test") ||
    (filter === "videos" && a.kind === "video") ||
    (filter === "resources" && a.kind === "resource");
  const visible = (s: BoardSection) => ({
    activities: filter === "skills" ? [] : listed(s.activities.filter(kindShown)),
    skills: filter === "all" || filter === "skills" ? listed(s.skills) : [],
  });
  const archivedCount = sections.reduce(
    (n, s) =>
      n +
      (filter === "skills" ? 0 : s.activities.filter((a) => a.archived && kindShown(a)).length) +
      (filter === "all" || filter === "skills" ? s.skills.filter((k) => k.archived).length : 0),
    0,
  );

  const destinations = [...units.map((u) => ({ id: u.id, title: u.title })), { id: null, title: "No unit" }];
  const empty = units.length === 0 && noUnit.activities.length === 0 && noUnit.skills.length === 0;

  return (
    <div className="space-y-4" aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="block w-60">
            <span className="sr-only">Search this class</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this class"
              className={`${inputClass} mt-0`}
            />
          </label>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {(["all", "practice", "labs", "tests", "videos", "resources", "skills"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium ${
                  filter === f
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {{ all: "All", practice: "Practice", labs: "Labs", tests: "Assessments", videos: "Videos", resources: "Resources", skills: "Skills" }[f]}
              </button>
            ))}
          </div>
          {(archivedCount > 0 || showArchived) && (
            <button
              type="button"
              aria-pressed={showArchived}
              onClick={() => setShowArchived((v) => !v)}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
            </button>
          )}
          <span role="status" className="text-sm text-slate-500">
            {pending ? "Saving…" : ""}
          </span>
        </div>
        <NewMenu
          practiceHref={newPracticeHref}
          courseId={courseId}
          skillHref={newSkillHref}
          onNewUnit={() => setCreating(true)}
          onNewLab={() => setPicking({ unitId: null, title: "No unit" })}
          onNewVideo={() => setAddingVideo({ unitId: null, title: "No unit" })}
        />
      </div>

      {creating && <NewUnitForm courseId={courseId} onDone={() => setCreating(false)} />}
      {picking && (
        <LabPicker
          key={keyOf(picking.unitId)}
          courseId={courseId}
          unitId={picking.unitId}
          unitTitle={picking.title}
          catalog={catalog}
          subject={subject}
          periods={periods}
          onDone={() => setPicking(null)}
        />
      )}
      {addingVideo && (
        <AddVideoPanel
          key={`video-${keyOf(addingVideo.unitId)}`}
          courseId={courseId}
          unitId={addingVideo.unitId}
          unitTitle={addingVideo.title}
          items={(sections.find((x) => x.id === addingVideo.unitId)?.activities ?? []).map((a) => ({ title: a.title }))}
          onDone={() => setAddingVideo(null)}
        />
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {empty ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-600">
          <p>This class has no units, practice, labs, assessments, videos or skills yet.</p>
          <p className="mt-1">
            Use + New to add a practice, a lab, an assessment, a video, a skill or a unit, or{" "}
            <Link href={courseImportPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
              import a Canvas course
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          {units.length === 0 && !creating && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-5 py-4 text-sm text-slate-600">
              <span>Group this class&rsquo;s practice, labs and skills into units, in the order you teach them.</span>
              <button type="button" onClick={() => setCreating(true)} className={secondaryButtonClass}>
                Create your first unit
              </button>
            </div>
          )}

          {[...units, noUnit].map((section, unitIndex) => {
            const shown = visible(section);
            const isNoUnit = section.id === null;
            if (isNoUnit && section.activities.length === 0 && section.skills.length === 0) return null;
            if (searching && shown.activities.length === 0 && shown.skills.length === 0) return null;
            const open = searching || isOpen(section);
            return (
              <UnitSection
                key={keyOf(section.id)}
                courseId={courseId}
                section={section}
                shown={shown}
                open={open}
                onToggle={() => setExpanded((e) => ({ ...e, [keyOf(section.id)]: !open }))}
                unitIndex={isNoUnit ? null : unitIndex}
                unitCount={units.length}
                destinations={destinations}
                dragged={dragged}
                setDragged={setDragged}
                over={over}
                setOver={setOver}
                onMove={moveTo}
                onMoveUnit={moveUnit}
                onStepUnit={(direction) => {
                  const ids = units.map((u) => u.id!);
                  const target = direction === "up" ? ids[unitIndex - 1] : ids[unitIndex + 2] ?? null;
                  moveUnit(section.id!, target);
                }}
                onRun={run}
                onAddLab={() => setPicking({ unitId: section.id, title: section.title })}
                onAddVideo={() => {
                  setAddingVideo({ unitId: section.id, title: section.title });
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                newPracticeHref={section.newPracticeHref}
                newSkillHref={section.newSkillHref}
                others={sections.filter((s) => s.id !== section.id)}
              />
            );
          })}

          <p className="text-sm text-slate-500">
            Drag a unit, practice, lab, assessment, video or skill by its <span aria-hidden>⋮⋮</span> handle: drop it on a row to take that
            row&rsquo;s place, or on a unit to add it at the end. Or use the arrows and &ldquo;Move to&rdquo;.
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function NewMenu({
  practiceHref,
  courseId,
  skillHref,
  onNewUnit,
  onNewLab,
  onNewVideo,
}: {
  practiceHref: string;
  courseId: string;
  skillHref: string;
  onNewUnit: () => void;
  onNewLab: () => void;
  onNewVideo: () => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details ref={ref} className="relative">
      <summary className={`${primaryButtonClass} cursor-pointer list-none`}>+ New</summary>
      <div role="menu" className="absolute right-0 z-10 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
        <MenuLink href={practiceHref} label="Practice" hint="until proficient" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewLab();
          }}
          className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
        >
          Lab<span className="text-xs text-slate-500"> · from the STEMwise catalog</span>
        </button>
        <NewAssessmentItem courseId={courseId} unitId={null} label="Assessment" hint="a timed quiz or test" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewVideo();
          }}
          className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
          data-testid="new-video"
        >
          Video<span className="text-xs text-slate-500"> · a YouTube, Vimeo or video link</span>
        </button>
        <NewResourceItem courseId={courseId} unitId={null} label="Resource" hint="notes, a study guide, a how-to" />
        <MenuLink href={skillHref} label="Skill" hint="with its questions" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewUnit();
          }}
          className="block w-full rounded-lg border-t border-slate-100 px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
        >
          Unit
        </button>
        <MenuLink href={courseImportPath(courseId)} label="Import a Canvas course" />
      </div>
    </details>
  );
}

/** Makes a draft assessment here and opens it (no New page: docs/one-page-builder-design.md §3). */
function NewAssessmentItem({ courseId, unitId, label, hint }: { courseId: string; unitId: string | null; label: string; hint: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        role="menuitem"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await addAssessment(courseId, unitId);
            if (r?.error) setError(r.error);
          })
        }
        className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-60"
        data-testid="new-assessment"
      >
        {pending ? "Making a draft…" : label}
        {!pending && <span className="text-xs text-slate-500"> · {hint}</span>}
      </button>
      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

/** Makes a draft resource here and opens it, like a new assessment. */
function NewResourceItem({ courseId, unitId, label, hint }: { courseId: string; unitId: string | null; label: string; hint: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        role="menuitem"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await newResource(courseId, unitId, "Untitled resource");
            if (r?.error) setError(r.error);
          })
        }
        className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-60"
        data-testid="new-resource"
      >
        {pending ? "Making a draft…" : label}
        {!pending && <span className="text-xs text-slate-500"> · {hint}</span>}
      </button>
      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

function MenuLink({ href, label, hint }: { href: string; label: string; hint?: string }) {
  return (
    <Link href={href} role="menuitem" className="block rounded-lg px-3 py-2 text-sm text-slate-900 hover:bg-slate-50">
      {label}
      {hint && <span className="text-xs text-slate-500"> · {hint}</span>}
    </Link>
  );
}

function NewUnitForm({ courseId, onDone }: { courseId: string; onDone: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(async (previous: UnitState, formData: FormData) => {
    const result = await createUnit(courseId, previous, formData);
    if (result?.saved) onDone();
    return result;
  }, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="min-w-64 flex-1">
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          New unit
        </label>
        <input
          id={`${id}-title`}
          name="title"
          required
          maxLength={120}
          autoFocus
          placeholder="e.g. Unit 3: Stoichiometry"
          className={inputClass}
        />
      </div>
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Adding…" : "Add unit"}
      </button>
      <button type="button" onClick={onDone} className="py-2 text-sm font-medium text-slate-600 hover:text-slate-900">
        Cancel
      </button>
      {state?.error && (
        <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------

type SectionProps = {
  courseId: string;
  section: BoardSection;
  shown: { activities: BoardActivity[]; skills: BoardSkill[] };
  open: boolean;
  onToggle: () => void;
  /** Null for No unit. */
  unitIndex: number | null;
  unitCount: number;
  destinations: { id: string | null; title: string }[];
  dragged: Dragged | null;
  setDragged: (d: Dragged | null) => void;
  over: string | null;
  setOver: (target: string | null) => void;
  onMove: (kind: "activity" | "skill", id: string, unitId: string | null, position: number | null) => void;
  onMoveUnit: (unitId: string, beforeUnitId: string | null) => void;
  onStepUnit: (direction: "up" | "down") => void;
  onRun: (action: () => Promise<UnitState>) => void;
  onAddLab: () => void;
  onAddVideo: () => void;
  newPracticeHref: string;
  newSkillHref: string;
  others: BoardSection[];
};

function UnitSection(props: SectionProps) {
  const { section, shown, open, dragged, setDragged, over, setOver, onMove } = props;
  const isNoUnit = section.id === null;
  const headingId = useId();
  const [renaming, setRenaming] = useState(false);
  const done = section.state === "done";

  // Dropping on the section (not on a row) puts the item at the end.
  const acceptsItem = dragged && dragged.kind !== "unit";
  const overHere = over === `unit:${keyOf(section.id)}`;
  // A unit dropped here goes before this one (No unit stays last); an item
  // dropped here (not on a row) goes to the end of this unit.
  const dropLine = overHere && dragged?.kind === "unit" && dragged.id !== section.id;
  const dropOutline = overHere && acceptsItem;
  const onDropSection = (e: React.DragEvent) => {
    if (!dragged) return;
    e.preventDefault();
    if (dragged.kind === "unit") {
      if (section.id) props.onMoveUnit(dragged.id, section.id);
    } else {
      onMove(dragged.kind, dragged.id, section.id, null);
    }
    setDragged(null);
  };

  return (
    <section
      aria-labelledby={headingId}
      onDragOver={(e) => {
        if (!dragged) return;
        e.preventDefault();
        setOver(`unit:${keyOf(section.id)}`);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && overHere) setOver(null);
      }}
      onDrop={onDropSection}
      className={`rounded-xl border bg-white shadow-xs ${
        dropOutline ? "border-brand-500 ring-2 ring-brand-500/40" : acceptsItem ? "border-brand-300" : "border-slate-200"
      } ${dropLine ? "shadow-[0_-4px_0_0_var(--color-brand-500)]" : ""}`}
    >
      <div
        draggable={!isNoUnit}
        onDragStart={(e) => {
          if (isNoUnit) return;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", section.title);
          setDragged({ kind: "unit", id: section.id! });
        }}
        onDragEnd={() => setDragged(null)}
        className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${open ? "border-b border-slate-100" : ""} ${
          isNoUnit ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {!isNoUnit && <DragHandle />}
          <button
            type="button"
            onClick={props.onToggle}
            aria-expanded={open}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <span aria-hidden className="w-4 text-slate-400">
              {open ? "▾" : "▸"}
            </span>
            <h2 id={headingId} className={`truncate text-base font-semibold ${done ? "text-slate-600" : "text-slate-900"}`}>
              {section.title}
            </h2>
          </button>
          {section.state === "current" && (
            <span className="rounded-md bg-accent-50 px-2 py-0.5 text-xs font-semibold text-accent-700">Current</span>
          )}
          {!open && <span className="text-sm text-slate-500">{section.summary}</span>}
        </div>
        <div className="flex items-center gap-1">
          <AddToUnit {...props} />
          {!isNoUnit && <UnitMenu {...props} onRename={() => setRenaming(true)} />}
        </div>
      </div>

      {renaming && section.id && (
        <RenameUnitForm courseId={props.courseId} unitId={section.id} title={section.title} onDone={() => setRenaming(false)} />
      )}

      {open && (
        <>
          {shown.activities.length === 0 && shown.skills.length === 0 && (
            <p className="px-5 py-4 text-sm text-slate-500">Nothing here yet. Use + Add to unit, or drag something in.</p>
          )}
          {shown.activities.length > 0 && (
            <ol>
              {shown.activities.map((a) => (
                <ActivityRow key={a.activityId} activity={a} shownList={shown.activities} {...props} />
              ))}
            </ol>
          )}
          {shown.skills.length > 0 && (
            <div className="rounded-b-xl border-t border-slate-200 bg-slate-50 px-5 py-3">
              <div className="flex items-center justify-between text-sm">
                <h3 className="font-semibold text-slate-900">
                  {isNoUnit ? "Skills not in a unit" : "Skills in this unit"} ({section.skills.length})
                </h3>
                <Link href={props.newSkillHref} className="font-medium text-brand-700 hover:text-brand-800">
                  + New skill
                </Link>
              </div>
              <ol className="mt-2 space-y-1.5">
                {shown.skills.map((k) => (
                  <SkillRow key={k.id} skill={k} shownList={shown.skills} {...props} />
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ActivityRow({
  activity: a,
  shownList,
  section,
  destinations,
  dragged,
  setDragged,
  over,
  setOver,
  onMove,
}: SectionProps & { activity: BoardActivity; shownList: BoardActivity[] }) {
  const all = section.activities.map((x) => x.activityId);
  const shown = shownList.map((x) => x.activityId);
  const step = (direction: "up" | "down") => {
    const position = stepAmong(all, shown, a.activityId, direction);
    if (position !== null) onMove("activity", a.activityId, section.id, position);
  };
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", a.title);
        setDragged({ kind: "activity", id: a.activityId });
      }}
      onDragEnd={() => setDragged(null)}
      onDragOver={(e) => {
        if (dragged?.kind !== "activity") return;
        e.preventDefault();
        e.stopPropagation();
        setOver(dragged.id === a.activityId ? null : `row:${a.activityId}`);
      }}
      onDrop={(e) => {
        if (dragged?.kind !== "activity") return;
        e.preventDefault();
        e.stopPropagation();
        if (dragged.id !== a.activityId) onMove("activity", dragged.id, section.id, all.indexOf(a.activityId) + 1);
        setDragged(null);
      }}
      className={`grid cursor-grab grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t border-slate-100 px-5 py-3 text-sm first:border-t-0 active:cursor-grabbing sm:grid-cols-[auto_minmax(0,1fr)_9rem_10rem_auto] ${
        over === `row:${a.activityId}` ? "shadow-[inset_0_3px_0_0_var(--color-brand-500)]" : ""
      }`}
    >
      <span className="flex items-center gap-2">
        <DragHandle />
        <KindTag kind={a.kind} testKind={a.testKind} />
      </span>
      <span className="min-w-0">
        <Link href={a.href} className="font-semibold text-slate-900 hover:text-brand-700">
          {a.title}
        </Link>
        {a.badge && <span className="ml-2 text-xs font-medium text-slate-500">{a.badge}</span>}
        <span className="block text-xs text-slate-500">{a.detail}</span>
      </span>
      <span className={a.periods ? "text-slate-600" : "text-slate-400"}>{a.periods ?? "Not assigned yet"}</span>
      <span className="text-slate-600 sm:text-right">
        {a.due ? (
          <>
            {a.closes ? (a.due.past ? "Closed " : "Closes ") : a.due.past ? "Was due " : "Due "}
            <LocalTime value={a.due.dueAt} dateOnly />
            {a.due.varies && <span className="block text-xs text-slate-500">dates vary</span>}
          </>
        ) : null}
      </span>
      <MoveControls
        label={a.title}
        index={shown.indexOf(a.activityId)}
        length={shown.length}
        onStep={step}
        destinations={destinations.filter((d) => d.id !== section.id)}
        onMoveTo={(unitId) => onMove("activity", a.activityId, unitId, null)}
      />
    </li>
  );
}

function SkillRow({
  skill: k,
  shownList,
  section,
  destinations,
  dragged,
  setDragged,
  over,
  setOver,
  onMove,
}: SectionProps & { skill: BoardSkill; shownList: BoardSkill[] }) {
  const all = section.skills.map((x) => x.id);
  const shown = shownList.map((x) => x.id);
  const step = (direction: "up" | "down") => {
    const position = stepAmong(all, shown, k.id, direction);
    if (position !== null) onMove("skill", k.id, section.id, position);
  };
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", k.title);
        setDragged({ kind: "skill", id: k.id });
      }}
      onDragEnd={() => setDragged(null)}
      onDragOver={(e) => {
        if (dragged?.kind !== "skill") return;
        e.preventDefault();
        e.stopPropagation();
        setOver(dragged.id === k.id ? null : `row:${k.id}`);
      }}
      onDrop={(e) => {
        if (dragged?.kind !== "skill") return;
        e.preventDefault();
        e.stopPropagation();
        if (dragged.id !== k.id) onMove("skill", dragged.id, section.id, all.indexOf(k.id) + 1);
        setDragged(null);
      }}
      className={`flex cursor-grab flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-3 py-1.5 text-sm active:cursor-grabbing ${
        k.needed > 0 && !k.archived ? "border-amber-300" : "border-slate-200"
      } ${over === `row:${k.id}` ? "shadow-[0_-3px_0_0_var(--color-brand-500)]" : ""}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <DragHandle />
        <span className="min-w-0">
        <Link href={k.href} className="font-medium text-slate-900 hover:text-brand-700">
          {k.title}
        </Link>
        {k.archived ? (
          <span className="text-slate-500"> · Archived</span>
        ) : k.needed > 0 ? (
          <span className="text-amber-800"> · {k.active} of 10 questions needed</span>
        ) : (
          <span className="text-slate-500"> · {k.active} questions</span>
        )}
        {k.shared && <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{k.shared}</span>}
        </span>
      </span>
      <MoveControls
        label={k.title}
        index={shown.indexOf(k.id)}
        length={shown.length}
        onStep={step}
        destinations={destinations.filter((d) => d.id !== section.id)}
        onMoveTo={(unitId) => onMove("skill", k.id, unitId, null)}
      />
    </li>
  );
}

/**
 * "Practice", "Lab" or "Assessment" (teachers see "Assessment" whatever the
 * kind column says: docs/one-page-builder-design.md §17), the same width so
 * titles line up.
 */
export function KindTag({ kind }: { kind: "practice" | "lab" | "test" | "video" | "resource"; testKind?: "quiz" | "test" }) {
  if (kind === "resource") {
    return (
      <span className="inline-block w-24 rounded-md bg-violet-50 px-2 py-0.5 text-center text-xs font-semibold text-violet-800">Resource</span>
    );
  }
  if (kind === "video") {
    return (
      <span className="inline-block w-24 rounded-md bg-sky-50 px-2 py-0.5 text-center text-xs font-semibold text-sky-800">Video</span>
    );
  }
  if (kind === "test") {
    return (
      <span className="inline-block w-24 rounded-md bg-amber-50 px-2 py-0.5 text-center text-xs font-semibold text-amber-800">
        Assessment
      </span>
    );
  }
  return kind === "lab" ? (
    <span className="inline-block w-24 rounded-md bg-brand-50 px-2 py-0.5 text-center text-xs font-semibold text-brand-700">Lab</span>
  ) : (
    <span className="inline-block w-24 rounded-md bg-accent-50 px-2 py-0.5 text-center text-xs font-semibold text-accent-700">Practice</span>
  );
}

/** Shows that the row or unit can be dragged (the whole row is the drag source). */
function DragHandle() {
  return (
    <span aria-hidden className="select-none text-base leading-none tracking-tighter text-slate-400" title="Drag to move">
      ⋮⋮
    </span>
  );
}

/** ↑, ↓ and a "Move to…" menu: the keyboard way to do what dragging does. */
function MoveControls({
  label,
  index,
  length,
  onStep,
  destinations,
  onMoveTo,
}: {
  label: string;
  index: number;
  length: number;
  onStep: (direction: "up" | "down") => void;
  destinations: { id: string | null; title: string }[];
  onMoveTo: (unitId: string | null) => void;
}) {
  return (
    <span className="col-span-full flex items-center justify-end gap-1 sm:col-span-1">
      <button
        type="button"
        onClick={() => onStep("up")}
        disabled={index === 0}
        aria-label={`Move ${label} up`}
        className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
      >
        ↑
      </button>
      <button
        type="button"
        onClick={() => onStep("down")}
        disabled={index === length - 1}
        aria-label={`Move ${label} down`}
        className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
      >
        ↓
      </button>
      {destinations.length > 0 && (
        <select
          aria-label={`Move ${label} to another unit`}
          value=""
          onChange={(e) => onMoveTo(e.target.value === NO_UNIT ? null : e.target.value)}
          // A long unit name would otherwise stretch the menu over the rest of the row.
          className="w-24 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-600"
        >
          <option value="" disabled>
            Move to…
          </option>
          {destinations.map((d) => (
            <option key={keyOf(d.id)} value={keyOf(d.id)}>
              {d.title}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------

/** "+ Add to unit": new practice, a lab or a skill here, or move something here from elsewhere in the class. */
function AddToUnit({ courseId, section, others, newPracticeHref, newSkillHref, onMove, onAddLab, onAddVideo }: SectionProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  const elsewhere = others.flatMap((o) => [
    ...o.activities.map((a) => ({
      value: `activity:${a.activityId}`,
      label: `${{ lab: "Lab", test: "Assessment", practice: "Practice", video: "Video", resource: "Resource" }[a.kind]} · ${a.title} (${o.title})`,
    })),
    ...o.skills.map((k) => ({ value: `skill:${k.id}`, label: `Skill · ${k.title} (${o.title})` })),
  ]);
  return (
    <details ref={ref} className="relative">
      <summary className="cursor-pointer list-none rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
        + Add to unit
      </summary>
      <div className="absolute right-0 z-10 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
        <MenuLink href={newPracticeHref} label="New practice here" />
        <button
          type="button"
          onClick={() => {
            ref.current?.removeAttribute("open");
            onAddLab();
          }}
          className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
        >
          Lab here<span className="text-xs text-slate-500"> · from the STEMwise catalog</span>
        </button>
        <NewAssessmentItem courseId={courseId} unitId={section.id} label="New assessment here" hint="a timed quiz or test" />
        <button
          type="button"
          onClick={() => {
            ref.current?.removeAttribute("open");
            onAddVideo();
          }}
          className="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-50"
        >
          Video here<span className="text-xs text-slate-500"> · a YouTube, Vimeo or video link</span>
        </button>
        <NewResourceItem courseId={courseId} unitId={section.id} label="New resource here" hint="notes, a study guide, a how-to" />
        <MenuLink href={newSkillHref} label="New skill here" />
        {elsewhere.length > 0 && (
          <label className="block border-t border-slate-100 px-3 py-2 text-sm text-slate-700">
            Move here from elsewhere
            <select
              value=""
              onChange={(e) => {
                const [kind, id] = e.target.value.split(":");
                ref.current?.removeAttribute("open");
                onMove(kind as "activity" | "skill", id, section.id, null);
              }}
              className={`${inputClass} text-sm`}
            >
              <option value="" disabled>
                Choose…
              </option>
              {elsewhere.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </details>
  );
}

function UnitMenu({
  courseId,
  section,
  unitIndex,
  unitCount,
  onStepUnit,
  onRun,
  onRename,
}: SectionProps & { onRename: () => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const item = (label: string, onClick: () => void, tone = "text-slate-900", disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        ref.current?.removeAttribute("open");
        onClick();
      }}
      className={`block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-40 ${tone}`}
    >
      {label}
    </button>
  );
  const unitId = section.id!;
  return (
    <details ref={ref} className="relative">
      <summary
        aria-label={`Options for ${section.title}`}
        className="cursor-pointer list-none rounded-md px-2 py-1 text-sm font-semibold text-slate-600 hover:bg-slate-100"
      >
        ⋯
      </summary>
      <div role="menu" className="absolute right-0 z-10 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
        {item("Rename", onRename)}
        {section.state === "current"
          ? item("Stop marking as current", () => onRun(() => setCurrentUnit(courseId, null)))
          : item("Mark as current", () => onRun(() => setCurrentUnit(courseId, unitId)))}
        {item("Move unit up", () => onStepUnit("up"), undefined, unitIndex === 0)}
        {item("Move unit down", () => onStepUnit("down"), undefined, unitIndex === unitCount - 1)}
        {item(
          "Delete unit",
          () => {
            if (window.confirm(`Delete ${section.title}? Its practice, labs and skills move to No unit. Nothing is lost.`)) {
              onRun(() => deleteUnit(courseId, unitId));
            }
          },
          "text-red-700",
        )}
      </div>
    </details>
  );
}

function RenameUnitForm({ courseId, unitId, title, onDone }: { courseId: string; unitId: string; title: string; onDone: () => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(async (previous: UnitState, formData: FormData) => {
    const result = await renameUnit(courseId, unitId, previous, formData);
    if (result?.saved) onDone();
    return result;
  }, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-5 py-3">
      <div className="min-w-64 flex-1">
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Unit name
        </label>
        <input id={`${id}-title`} name="title" required maxLength={120} defaultValue={title} autoFocus className={inputClass} />
      </div>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={onDone} className="py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        Cancel
      </button>
      {state?.error && (
        <p role="alert" className="basis-full rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
