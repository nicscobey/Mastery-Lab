"use client";

import { EmptyClass } from "@/app/ui/class-start";
import { askConfirm } from "@/app/ui/confirm";
import { KindIcon, KindTag } from "@/app/ui/kind-tag";
import { MenuLine, MenuWords } from "@/app/ui/menu";
import { DetailsCaret } from "@/app/ui/caret";
import Link from "next/link";
import { useActionState, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { AddVideoPanel } from "@/app/ui/add-video";
import { LabPicker } from "@/app/ui/lab-picker";
import { addAssessment } from "@/lib/assessment-actions";
import { newResource } from "@/lib/resource-actions";
import { LocalTime, localInputToIso, useInBrowser } from "@/app/ui/local-time";
import { EyeButton, ShowPanel, type Blocked } from "@/app/ui/show-panel";
import { AddFileItem, AddLinkItem, EditLinkItem } from "@/app/ui/unit-links";
import { AddNote, HeadingDates, HeadingTitle, NoteText, UnitOverview } from "@/app/ui/unit-notes";
import { removeUnitNote } from "@/lib/unit-note-actions";
import { leadRowLabel, WEEK_COLUMNS, weekRows, type UnitView } from "@/lib/unit-weeks";
import { headingDates } from "@/lib/unit-notes";
import { addHandIn } from "@/lib/hand-in-actions";
import { applyMove, besideRow, dropSide, matchesSearch, startOpen, startsExpanded, stepAmong, type BoardMove, type DropSide, type UnitState as Standing } from "@/lib/class-units";
import type { LabInfo } from "@/lib/labs/registry";
import { copyInPath, courseImportPath, rubricsPath } from "@/lib/paths";
import { eyeLabel, type ItemVisibility, type UnitVisibility } from "@/lib/visibility";
import { hideItems, setUnitVisibility, showItems, showUnitAndEverything, type ShowInput, type VisibilityResult } from "@/lib/visibility-actions";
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
  kind: "practice" | "lab" | "test" | "video" | "handin" | "resource" | "heading" | "text" | "link" | "file";
  /** A test's type, for its tag. */
  testKind?: "quiz" | "test";
  href: string;
  title: string;
  archived: boolean;
  /** "Archived", or null. */
  badge: string | null;
  /** "3 skills" (practice), "From STEMwise · 40 min" (lab) or "30 min" (test). */
  detail: string;
  /** A hand-in with work waiting for a score, and where to grade it. */
  toGrade?: { count: number; href: string };
  /** Shown to students, to which periods, from when (U1: the eye). */
  visibility: ItemVisibility;
  /** The live periods it's shown to (Undo after hiding gives them back). */
  shownTo: string[];
  /** Shows at once, with no panel: a resource, a video with no questions. */
  immediate: boolean;
  /** Why it can't be shown yet, each with a link to the fix. */
  blocked: Blocked[];
  due: { dueAt: string; varies: boolean; past: boolean } | null;
  /** When it was due in Canvas, if that's still to come: fills in Due when it's shown. */
  canvasDue?: string | null;
  /** Tests close rather than fall due. */
  closes?: boolean;
  /** More words "Search this class" looks in (a resource's text). */
  searchText?: string;
  /** A heading or text (U2), typed in place in the list; or a link or file (U3). */
  note?: { noteId: string; html: string; startsOn: string | null; endsOn: string | null; url?: string | null };
};

/** What "+ Add" can put in place in the list: headings and text (U2), links and files (U3). */
type AddKind = "heading" | "text" | "link" | "file";

/** Headings and text (U2): parts of the list, not work. */
const isNote = (a: { kind: BoardActivity["kind"] }) => a.kind === "heading" || a.kind === "text";
/** Links and files (U3): a row that opens something, kept with the notes. */
const isLinkOrFile = (a: { kind: BoardActivity["kind"] }) => a.kind === "link" || a.kind === "file";
/** Shown by a flag, to the whole class, at once: resources, headings, text, links and files. */
const isFlagged = (a: { kind: BoardActivity["kind"] }) => a.kind === "resource" || isNote(a) || isLinkOrFile(a);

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
  /** Shown to students (No unit always is). */
  visibility: UnitVisibility;
  /** When a unit that shows on a date shows. */
  showsAt: string | null;
  /** The unit's overview (U2), Full level rich text; "" if none. */
  overviewHtml: string;
  summary: string;
  newPracticeHref: string;
  newSkillHref: string;
  activities: BoardActivity[];
  skills: BoardSkill[];
};

export type BoardFilter = "all" | "practice" | "labs" | "tests" | "videos" | "handins" | "resources" | "skills";
type Filter = BoardFilter;
type Dragged = { kind: "activity" | "skill" | "unit"; id: string };

const NO_UNIT = "none";
const keyOf = (id: string | null) => id ?? NO_UNIT;

export function UnitsBoard({
  courseId,
  sections: saved,
  newPracticeHref,
  newSkillHref,
  initialFilter = "all",
  initialView = "list",
  catalog,
  subject,
  periods,
  gradeCategories,
  canCopy,
}: {
  courseId: string;
  /** Units in order, then No unit (always last). */
  sections: BoardSection[];
  newPracticeHref: string;
  newSkillHref: string;
  /** From ?show= (the old Reviews and Question Bank lists land on a filter). */
  initialFilter?: Filter;
  /** From ?view=week (U5): each unit as rows of days. */
  initialView?: UnitView;
  /** The STEMwise lab catalog, for the lab picker. */
  catalog: LabInfo[];
  /** The class's subject: the picker shows its labs first (decision 9). */
  subject: string;
  /** The class's live periods, for the picker's Assign now. */
  periods: { id: string; label: string }[];
  /** For a graded lab's category in the picker's Assign now. */
  gradeCategories: { categories: { id: string; name: string }[]; labDefault: string | null };
  /** The teacher has another class with something in it: "Copy in a past class" can bring it here. */
  canCopy: boolean;
}) {
  const [sections, showMove] = useOptimistic(saved, applyMove<BoardSection>);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);
  // List or Week by week (U5). Kept in the address, so a reload keeps it.
  const [view, setViewState] = useState<UnitView>(initialView);
  const setView = (v: UnitView) => {
    setViewState(v);
    const url = new URL(window.location.href);
    if (v === "week") url.searchParams.set("view", "week");
    else url.searchParams.delete("view");
    // null, not history.state: Next then takes the new address into its
    // router, so a refresh after a save keeps ?view=week.
    window.history.replaceState(null, "", url);
  };
  // Archived practice and skills are hidden until asked for (phase 3 plan, decision 5).
  const [showArchived, setShowArchived] = useState(false);
  // Units the teacher opened or closed; the rest follow the rule (startOpen,
  // decided once as the page opens, so moving things never opens or closes a
  // unit). Marking another unit current starts over, so the new current unit
  // opens and past ones close.
  const currentId = sections.find((s) => s.state === "current")?.id ?? null;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [expandedFor, setExpandedFor] = useState(currentId);
  if (expandedFor !== currentId) {
    setExpandedFor(currentId);
    setExpanded({});
  }
  const [start] = useState(() => startOpen(saved));
  const isOpen = (s: BoardSection) =>
    expanded[keyOf(s.id)] ?? (s.id === null ? start.noUnit : s.state === "open" ? start.all || s.id === start.first : startsExpanded(s.state));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dragged, setDraggedState] = useState<Dragged | null>(null);
  // Where a drop would land, for the line or outline: "row:<id>:<side>", "unit:<key>:<side>", "unit:<key>" (at the end of it).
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
  // Select (U1): ticked rows, and the last one ticked (shift-click ranges from it).
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [panel, setPanel] = useState<{ key: string; ids: string[]; except: string[]; startOn?: "now" | "date"; note?: string } | null>(null);
  const [unitPanel, setUnitPanel] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  const units = sections.filter((s) => s.id !== null);
  const noUnit = sections.find((s) => s.id === null)!;
  const searching = query.trim() !== "";

  // A move shows at once; the saved order takes over when the server answers (the old order again if it couldn't).
  const run = (action: () => Promise<UnitState>, move?: BoardMove) =>
    startTransition(async () => {
      if (move) showMove(move);
      const result = await action();
      setError(result?.error ?? null);
    });

  const moveTo = (kind: "activity" | "skill", id: string, unitId: string | null, position: number | null) =>
    run(() => (kind === "activity" ? moveActivity(courseId, id, unitId, position) : moveSkill(courseId, id, unitId, position)), {
      kind,
      id,
      unitId,
      position,
    });

  const moveUnit = (unitId: string, beforeUnitId: string | null) => {
    const order = units.map((u) => u.id!).filter((id) => id !== unitId);
    const at = beforeUnitId ? order.indexOf(beforeUnitId) : order.length;
    order.splice(at < 0 ? order.length : at, 0, unitId);
    run(() => reorderUnits(courseId, order), { kind: "units", order });
  };

  const listed = <T extends { archived: boolean; title: string; searchText?: string }>(items: T[]) =>
    items.filter((x) => (showArchived || !x.archived) && (matchesSearch(x.title, query) || (x.searchText !== undefined && searching && matchesSearch(x.searchText, query))));
  // Headings and text show with everything (All), and while searching.
  const kindShown = (a: BoardActivity) =>
    filter === "all" ||
    (filter === "practice" && a.kind === "practice") ||
    (filter === "labs" && a.kind === "lab") ||
    (filter === "tests" && a.kind === "test") ||
    (filter === "videos" && a.kind === "video") ||
    (filter === "handins" && a.kind === "handin") ||
    // Links and files (U3) are things to read too.
    (filter === "resources" && (a.kind === "resource" || isLinkOrFile(a)));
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

  // --- Show / hide and Select (U1) ---------------------------------------
  const byId = new Map(sections.flatMap((x) => x.activities).map((a) => [a.activityId, a]));
  // The rows on screen, top to bottom: shift-click ticks a range of these.
  const order = [...units, noUnit].flatMap((x) => (searching || isOpen(x) ? visible(x).activities.map((a) => a.activityId) : []));
  const report = (r: VisibilityResult, undo?: () => void) => {
    setError(r.error ?? null);
    setToast(r.message ? { text: r.message, undo: r.ok ? undo : undefined } : null);
  };
  const show = (ids: string[], input: ShowInput, undoable: boolean) =>
    startTransition(async () => {
      const r = await showItems(courseId, ids, input);
      if (r.ok) setPanel(null);
      report(r, undoable ? () => hide(ids, true, false) : undefined);
    });
  // Undo gives each item back to the periods it was shown to (their old rows and dates).
  const hide = (ids: string[], confirmed = false, undoable = true) => {
    const before = ids.map((id) => ({ id, periods: byId.get(id)?.shownTo ?? [] }));
    startTransition(async () => {
      let r = await hideItems(courseId, ids, confirmed);
      if (r.confirm) {
        if (!(await askConfirm({ message: r.confirm, action: "Hide" }))) return;
        r = await hideItems(courseId, ids, true);
      }
      report(
        r,
        undoable
          ? () =>
              startTransition(async () => {
                for (const b of before) {
                  const x = await showItems(courseId, [b.id], { periodIds: b.periods, opensAt: null, dueAt: null });
                  if (x.error) return report(x);
                }
                setToast({ text: "Shown to students again" });
              })
          : undefined,
      );
    });
  };
  const allPeriods = periods.map((p) => p.id);
  const onEye = (a: BoardActivity) => {
    setToast(null);
    if (!a.visibility.hidden) return hide([a.activityId]);
    if (a.immediate && a.blocked.length === 0) {
      return show([a.activityId], { periodIds: isFlagged(a) ? [] : allPeriods, opensAt: null, dueAt: null }, true);
    }
    setPanel(panel?.key === a.activityId ? null : { key: a.activityId, ids: [a.activityId], except: [] });
  };
  const onTick = (id: string, shift: boolean) => {
    setSelecting(true);
    if (shift && anchor && order.includes(anchor) && order.includes(id)) {
      const [from, to] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
      const range = order.slice(from, to + 1);
      setSelected((x) => [...new Set([...x, ...range])]);
    } else {
      setSelected((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
    }
    setAnchor(id);
  };
  const doneSelecting = () => {
    setSelecting(false);
    setSelected([]);
    setAnchor(null);
    if (panel?.key === "bulk") setPanel(null);
  };
  const renderPanel = () => {
    if (!panel) return null;
    const items = panel.ids.map((id) => byId.get(id)).filter((a): a is BoardActivity => Boolean(a));
    const blocked = items.flatMap((a) => a.blocked.map((b) => ({ ...b, text: items.length > 1 ? `${a.title}: ${b.text}` : b.text })));
    const ready = items.filter((a) => a.blocked.length === 0);
    const one = items.length === 1 ? items[0] : null;
    return (
      <ShowPanel
        key={`${panel.key}:${panel.ids.join(",")}`}
        title={one ? `Show ${one.title}` : `Show ${items.length} items`}
        periods={periods}
        except={panel.except}
        blocked={ready.length === 0 ? blocked : []}
        skipped={ready.length > 0 ? blocked : []}
        note={panel.note}
        practice={items.some((a) => a.kind === "practice")}
        startOn={panel.startOn}
        canvasDue={one?.canvasDue}
        busy={pending}
        onCancel={() => setPanel(null)}
        onShow={(input) => show(ready.map((a) => a.activityId), input, false)}
      />
    );
  };
  const bulkShow = (startOn: "now" | "date") => {
    setToast(null);
    const items = selected.map((id) => byId.get(id)).filter((a): a is BoardActivity => Boolean(a) && !a!.archived);
    const hidden = items.filter((a) => a.visibility.hidden);
    if (hidden.length === 0) {
      setPanel(null);
      setError(startOn === "date" ? "Set dates works on hidden items. To change the dates of shown work, open it." : "Everything selected is already shown.");
      return;
    }
    if (startOn === "now" && hidden.every(isFlagged)) {
      return show(hidden.map((a) => a.activityId), { periodIds: [], opensAt: null, dueAt: null }, true);
    }
    const shownCount = items.length - hidden.length;
    setError(null);
    setPanel({
      key: "bulk",
      ids: hidden.map((a) => a.activityId),
      except: [],
      startOn,
      note: shownCount > 0 ? `${shownCount} already shown ${shownCount === 1 ? "item keeps its" : "items keep their"} dates; open ${shownCount === 1 ? "it" : "each"} to change them.` : undefined,
    });
  };
  const onUnitEye = (x: BoardSection) => {
    setToast(null);
    if (!x.id) return;
    const unitId = x.id;
    if (x.visibility === "hidden") return setUnitPanel(unitPanel === unitId ? null : unitId);
    startTransition(async () => {
      const r = await setUnitVisibility(courseId, unitId, { hidden: true, showsAt: null });
      report(r, () =>
        startTransition(async () => report(await setUnitVisibility(courseId, unitId, { hidden: false, showsAt: x.visibility === "scheduled" ? x.showsAt : null }))),
      );
    });
  };
  const onUnitShowAll = async (x: BoardSection) => {
    if (!x.id) return;
    const unitId = x.id;
    const message = `Show ${x.title} and everything in it to ${periods.length === 1 ? "your period" : `all ${periods.length} periods`}, now? Work that was never shown gets no Due: set one on its page.`;
    if (!(await askConfirm({ message, action: "Show everything" }))) return;
    startTransition(async () => report(await showUnitAndEverything(courseId, unitId, allPeriods)));
  };
  const renderUnitPanel = (x: BoardSection) => (
    <UnitShowPanel
      title={x.title}
      busy={pending}
      onCancel={() => setUnitPanel(null)}
      onShow={(showsAt) =>
        startTransition(async () => {
          const r = await setUnitVisibility(courseId, x.id!, { hidden: false, showsAt });
          if (r.ok) setUnitPanel(null);
          report(r, () => startTransition(async () => report(await setUnitVisibility(courseId, x.id!, { hidden: true, showsAt: null }))));
        })
      }
    />
  );
  const kit: RowKit = {
    selecting,
    selected,
    busy: pending,
    onTick,
    onEye,
    onShowMore: (a) => setPanel({ key: a.activityId, ids: [a.activityId], except: a.shownTo }),
    panel,
    renderPanel,
    onUnitEye,
    onUnitShowAll,
    unitPanel,
    renderUnitPanel,
  };

  const empty = units.length === 0 && noUnit.activities.length === 0 && noUnit.skills.length === 0;

  return (
    <div className="space-y-4" aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-3 sideways:gap-2">
        <div className={`flex flex-wrap items-center gap-3 sideways:contents ${empty ? "hidden" : ""}`}>
          <label className="block w-60 sideways:w-40">
            <span className="sr-only">Search this class</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search this class"
              className={`${inputClass} mt-0`}
            />
          </label>
          <div role="group" aria-label="View" className="segments">
            {(["list", "week"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className="segment"
              >
                {v === "list" ? "List" : "Week by week"}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5 sideways:order-last sideways:w-full sideways:flex-nowrap sideways:overflow-x-auto sideways:p-1">
            {(["all", "practice", "labs", "tests", "videos", "handins", "resources", "skills"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className="chip"
              >
                {{ all: "All", practice: "Practice", labs: "Labs", tests: "Assessments", videos: "Videos", handins: "Hand-ins", resources: "Resources", skills: "Skills" }[f]}
              </button>
            ))}
          </div>
          {(archivedCount > 0 || showArchived) && (
            <button
              type="button"
              aria-pressed={showArchived}
              onClick={() => setShowArchived((v) => !v)}
              className="min-h-9 text-sm font-semibold text-brand-700 underline"
            >
              {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
            </button>
          )}
          <span role="status" className="text-sm text-slate-500">
            {pending ? "Saving…" : ""}
          </span>
        </div>
        {/* At the right, also on a line of its own: + New's menu opens to the left, and would slide under the side menu. */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selecting}
            onClick={() => (selecting ? doneSelecting() : setSelecting(true))}
            className={secondaryButtonClass}
          >
            Select
          </button>
        <NewMenu
          practiceHref={newPracticeHref}
          courseId={courseId}
          canCopy={canCopy}
          skillHref={newSkillHref}
          onNewUnit={() => setCreating(true)}
          onNewLab={() => setPicking({ unitId: null, title: "No unit" })}
          onNewVideo={() => setAddingVideo({ unitId: null, title: "No unit" })}
        />
        </div>
      </div>

      {selecting && (
        <SelectBar
          count={selected.length}
          destinations={destinations}
          busy={pending}
          onShow={() => bulkShow("now")}
          onHide={() => {
            setPanel(null);
            hide(selected);
          }}
          onSetDates={() => bulkShow("date")}
          onMoveTo={(unitId) =>
            startTransition(async () => {
              for (const id of selected) {
                const r = await moveActivity(courseId, id, unitId, null);
                if (r?.error) return setError(r.error);
              }
              setError(null);
              setToast({ text: `Moved ${selected.length} ${selected.length === 1 ? "item" : "items"}` });
            })
          }
          onDone={doneSelecting}
          panel={panel?.key === "bulk" ? renderPanel() : null}
        />
      )}

      {toast && (
        <div role="status" className="flex flex-wrap items-center gap-3 on-dark rounded-[10px] border-[1.5px] border-white bg-ink px-4 py-2.5 text-sm text-white" data-testid="toast">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                const undo = toast.undo!;
                setToast(null);
                undo();
              }}
              className="btn btn-small border-white text-white hover:bg-white/14"
            >
              Undo
            </button>
          )}
          <button type="button" onClick={() => setToast(null)} aria-label="Close" className="icon-button ml-auto text-white">
            ✕
          </button>
        </div>
      )}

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
          gradeCategories={gradeCategories}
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
        !creating && <EmptyClass courseId={courseId} canCopy={canCopy} onNewUnit={() => setCreating(true)} />
      ) : (
        <>
          {units.length === 0 && !creating && (
            <div className="flex flex-wrap items-center justify-between gap-3 empty-state px-5 py-4 text-sm">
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
                view={view}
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
                kit={kit}
              />
            );
          })}

          <p className="text-sm text-slate-500">
            Drag anything by its <span aria-hidden>⋮⋮</span> handle or its name. The gold line shows where it will go. Drop it on a
            unit&rsquo;s name to add it at the end of that unit. Or use the arrows and &ldquo;Move to&rdquo;.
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
  canCopy,
  skillHref,
  onNewUnit,
  onNewLab,
  onNewVideo,
}: {
  practiceHref: string;
  courseId: string;
  canCopy: boolean;
  skillHref: string;
  onNewUnit: () => void;
  onNewLab: () => void;
  onNewVideo: () => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details ref={ref} className="group relative">
      <summary className={`${primaryButtonClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        + New <DetailsCaret />
      </summary>
      <div role="menu" className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-80">
        <MenuLink icon={<KindIcon kind="practice" />} href={practiceHref} label="Practice" hint="until proficient" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewLab();
          }}
          className="menu-item"
        >
          <MenuWords icon={<KindIcon kind="lab" />} label="Lab" hint="from the STEMwise catalog" />
        </button>
        <NewAssessmentItem courseId={courseId} unitId={null} label="Assessment" hint="a timed quiz or test" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewVideo();
          }}
          className="menu-item"
          data-testid="new-video"
        >
          <MenuWords icon={<KindIcon kind="video" />} label="Video" hint="a YouTube, Vimeo or video link" />
        </button>
        <NewResourceItem courseId={courseId} unitId={null} label="Resource" hint="notes, a study guide, a how-to" />
        <NewHandInItem courseId={courseId} unitId={null} label="Hand-in" />
        <MenuLink icon={<SkillIcon />} href={skillHref} label="Skill" hint="with its questions" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            close();
            onNewUnit();
          }}
          className="menu-item"
        >
          <MenuWords icon={<StackIcon />} label="Unit" />
        </button>
        <MenuLink icon={<RubricIcon />} href={rubricsPath(courseId)} label="Rubrics" hint="make, change or share them" />
        {canCopy && <MenuLink icon={<CopyIcon />} href={copyInPath(courseId)} label="Copy in a past class" hint="all of it, or some units" />}
        <MenuLink icon={<ImportIcon />} href={courseImportPath(courseId)} label="Import a Canvas course" />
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
        disabled={pending} aria-busy={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await addAssessment(courseId, unitId);
            if (r?.error) setError(r.error);
          })
        }
        className="menu-item"
        data-testid="new-assessment"
      >
        <MenuWords icon={<KindIcon kind="test" />} label={pending ? "Making a draft…" : label} hint={pending ? null : hint} />
      </button>
      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

/** Makes a hand-in here and opens it with its name ready to type. */
function NewHandInItem({ courseId, unitId, label }: { courseId: string; unitId: string | null; label: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        role="menuitem"
        disabled={pending} aria-busy={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await addHandIn(courseId, unitId);
            if (r?.error) setError(r.error);
          })
        }
        className="menu-item"
        data-testid="new-hand-in"
      >
        <MenuWords icon={<KindIcon kind="handin" />} label={pending ? "Making it…" : label} hint={pending ? null : "photos of work on paper"} />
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
        disabled={pending} aria-busy={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await newResource(courseId, unitId, "Untitled resource");
            if (r?.error) setError(r.error);
          })
        }
        className="menu-item"
        data-testid="new-resource"
      >
        <MenuWords icon={<KindIcon kind="resource" />} label={pending ? "Making a draft…" : label} hint={pending ? null : hint} />
      </button>
      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

function MenuLink({ href, label, hint, icon }: { href: string; label: string; hint?: string; icon: React.ReactNode }) {
  return (
    <Link href={href} role="menuitem" className="menu-item">
      <MenuWords icon={icon} label={label} hint={hint} />
    </Link>
  );
}

const line = { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", className: "size-5 shrink-0", "aria-hidden": true } as const;

/** Skills: a light bulb. */
function SkillIcon() {
  return (
    <svg {...line}>
      <path d="M6 11.5C6 10 3.5 9 3.5 6.2a4.5 4.5 0 0 1 9 0C12.5 9 10 10 10 11.5zM6.5 14h3" />
    </svg>
  );
}

/** A unit: a stack of sheets. */
function StackIcon() {
  return (
    <svg {...line}>
      <path d="M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3" />
    </svg>
  );
}

/** Rubrics: a small table. */
function RubricIcon() {
  return (
    <svg {...line}>
      <path d="M2 3h12v10H2zM2 6.5h12M2 9.8h12M6 3v10" />
    </svg>
  );
}

/** Copy: two sheets. */
function CopyIcon() {
  return (
    <svg {...line}>
      <path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />
    </svg>
  );
}

/** Bring something in. */
function ImportIcon() {
  return (
    <svg {...line}>
      <path d="M8 2v8M5 7l3 3 3-3M2.5 11v2.5h11V11" />
    </svg>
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
    <form action={action} className="flex flex-wrap items-end panel gap-3 p-4">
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
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Adding…" : "Add unit"}
      </button>
      <button type="button" onClick={onDone} className={secondaryButtonClass}>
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
  /** List or Week by week (U5). */
  view: UnitView;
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
  kit: RowKit;
};

/** Show / hide and Select (U1), handed to every row and unit header. */
type RowKit = {
  selecting: boolean;
  selected: string[];
  busy: boolean;
  /** Ticks or unticks a row (shift: the range from the last one ticked); starts Select. */
  onTick: (activityId: string, shift: boolean) => void;
  /** The row's eye: hide, show at once, or open the panel. */
  onEye: (a: BoardActivity) => void;
  /** "Show to other periods…". */
  onShowMore: (a: BoardActivity) => void;
  /** The open show panel: under a row (its id) or by the Select bar ("bulk"). */
  panel: { key: string } | null;
  renderPanel: () => React.ReactNode;
  /** The unit's eye and its ⋯ items. */
  onUnitEye: (s: BoardSection) => void;
  onUnitShowAll: (s: BoardSection) => void;
  unitPanel: string | null;
  renderUnitPanel: (s: BoardSection) => React.ReactNode;
};

function UnitSection(props: SectionProps) {
  const { section, shown, open, dragged, setDragged, over, setOver, onMove } = props;
  const isNoUnit = section.id === null;
  const headingId = useId();
  const [renaming, setRenaming] = useState(false);
  // U2: a heading or text being added (at a position, or the end), and the overview being written.
  const [adding, setAdding] = useState<{ kind: AddKind; position: number | null } | null>(null);
  const [writingOverview, setWritingOverview] = useState(false);
  const inBrowser = useInBrowser();
  const unitHidden = section.visibility !== "shown";
  const unitLabel =
    section.visibility === "hidden"
      ? "Unit hidden from students. Click to show."
      : section.visibility === "scheduled"
        ? `Unit shows ${inBrowser && section.showsAt ? whenText(section.showsAt) : "on a date"}. Click to hide.`
        : "Unit shown to students. Click to hide.";

  // An item dropped on the unit but not in its list (its name, say) goes at the end.
  const acceptsItem = dragged && dragged.kind !== "unit";
  const here = `unit:${keyOf(section.id)}`;
  const dropOutline = over === here && acceptsItem;
  // A unit takes the place of the one it's dropped on: before it going up,
  // after it going down. On No unit (always last) it goes last.
  const unitIds = props.destinations.flatMap((d) => (d.id === null ? [] : [d.id]));
  const unitSide = (): DropSide | null => {
    if (dragged?.kind !== "unit") return null;
    if (section.id === null) return unitIds.at(-1) === dragged.id ? null : "before";
    return dropSide(unitIds, dragged.id, section.id, false);
  };
  const onDropSection = (e: React.DragEvent) => {
    if (!dragged) return;
    e.preventDefault();
    if (dragged.kind === "unit") {
      const side = unitSide();
      if (side === "before") props.onMoveUnit(dragged.id, section.id);
      if (side === "after") props.onMoveUnit(dragged.id, unitIds[unitIds.indexOf(section.id!) + 1] ?? null);
    } else {
      onMove(dragged.kind, dragged.id, section.id, null);
    }
    setDragged(null);
  };
  const listDrop = (kind: "activity" | "skill", all: string[]) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (dragged?.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      const spot = spotIn(e.currentTarget, e.clientY, dragged.id);
      setOver(spot && `row:${spot.id}:${spot.side}`);
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      if (dragged?.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      const spot = spotIn(e.currentTarget, e.clientY, dragged.id);
      const position = spot && besideRow(all, dragged.id, spot.id, spot.side);
      if (position !== null) onMove(kind, dragged.id, section.id, position);
      setDragged(null);
    },
  });

  return (
    <section
      aria-labelledby={headingId}
      onDragOver={(e) => {
        if (!dragged) return;
        e.preventDefault();
        const side = unitSide();
        setOver(dragged.kind !== "unit" ? here : side && `${here}:${side}`);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={onDropSection}
      data-hidden={unitHidden ? "" : undefined}
      className={`panel ${open ? "unit-open" : ""} ${unitHidden ? "border-dashed" : ""} ${dropOutline ? "ring-4 ring-gold" : ""} ${dropLine(over, here)} ${
        dragged?.kind === "unit" && dragged.id === section.id ? "opacity-50" : ""
      }`}
    >
      <div
        draggable={!isNoUnit}
        onDragStart={(e) => {
          if (isNoUnit) return;
          startDrag(e, section.title);
          setDragged({ kind: "unit", id: section.id! });
        }}
        onDragEnd={() => setDragged(null)}
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5 ${open ? "unit-bar on-dark rounded-t-[9px]" : "rounded-[9px] bg-white"} ${
          isNoUnit ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {!isNoUnit && <DragHandle />}
          <button
            type="button"
            onClick={props.onToggle}
            aria-expanded={open}
            className="flex min-h-11 min-w-0 items-center gap-2 text-left lg:pointer-fine:min-h-8"
          >
            <span aria-hidden className="w-4 shrink-0">
              {open ? "▾" : "▸"}
            </span>
            <h2
              id={headingId}
              className={`unit-name min-w-0 leading-tight font-semibold [overflow-wrap:anywhere] ${open ? "text-lg" : "text-base"}`}
            >
              {section.title}
            </h2>
          </button>
          {section.visibility === "hidden" && <span className="text-sm text-slate-500">Hidden from students</span>}
          {section.visibility === "scheduled" && section.showsAt && (
            <span className="text-sm text-slate-500">
              Shows <LocalTime value={section.showsAt} />
            </span>
          )}
          {section.state === "current" && (
            <span className="unit-current px-2 text-xs font-semibold">Current</span>
          )}
          {!open && <span className="text-sm text-slate-500">{section.summary}</span>}
        </div>
        <div className="flex items-center gap-1">
          <AddToUnit
            {...props}
            onAddNote={(kind) => {
              setAdding({ kind, position: null });
              if (!open) props.onToggle();
            }}
          />
          {!isNoUnit && <EyeButton state={section.visibility} label={unitLabel} onClick={() => props.kit.onUnitEye(section)} disabled={props.kit.busy} />}
          {!isNoUnit && (
            <UnitMenu
              {...props}
              onRename={() => setRenaming(true)}
              onOverview={() => {
                setWritingOverview(true);
                if (!open) props.onToggle();
              }}
            />
          )}
        </div>
      </div>
      {props.kit.unitPanel !== null && props.kit.unitPanel === section.id && props.kit.renderUnitPanel(section)}

      {renaming && section.id && (
        <RenameUnitForm courseId={props.courseId} unitId={section.id} title={section.title} onDone={() => setRenaming(false)} />
      )}

      {open && (
        <>
          {section.id && (
            <UnitOverview
              courseId={props.courseId}
              unitId={section.id}
              html={section.overviewHtml}
              editing={writingOverview}
              onDone={() => setWritingOverview(false)}
            />
          )}
          {shown.activities.length === 0 && shown.skills.length === 0 && !adding && (
            <p className="px-5 py-4 text-sm text-slate-500">
              {isNoUnit ? "Nothing here yet. Use + Add to unit, or drag something in." : "Nothing here yet. Add a heading, or add work from + Add to unit."}
            </p>
          )}
          {props.view === "week" && shown.activities.length > 0 && (
            <WeekTable {...props} onAddDay={() => setAdding({ kind: "heading", position: null })} />
          )}
          {props.view === "list" && shown.activities.length > 0 && (
            <ol className="unit-list" {...listDrop("activity", section.activities.map((x) => x.activityId))}>
              {shown.activities.map((a) => {
                const at = section.activities.findIndex((x) => x.activityId === a.activityId) + 2;
                return (
                  <ActivityRow
                    key={a.activityId}
                    activity={a}
                    shownList={shown.activities}
                    {...props}
                    onInsert={(kind) => setAdding({ kind, position: at })}
                    insertForm={
                      adding && adding.position === at ? (
                        <li className="unit-plain">
                          <AddForm courseId={props.courseId} unitId={section.id} position={at} kind={adding.kind} onDone={() => setAdding(null)} />
                        </li>
                      ) : null
                    }
                  />
                );
              })}
            </ol>
          )}
          {adding && (adding.position === null || shown.activities.length === 0 || props.view === "week") && (
            <AddForm courseId={props.courseId} unitId={section.id} position={null} kind={adding.kind} onDone={() => setAdding(null)} />
          )}
          {shown.skills.length > 0 && (
            <div className="rounded-b-[8px] border-t border-slate-200 bg-slate-50 px-4 py-2">
              <div className="flex items-center justify-between text-sm">
                <h3 className="font-semibold text-slate-900">
                  {isNoUnit ? "Skills not in a unit" : "Skills in this unit"} ({section.skills.length})
                </h3>
                <Link href={props.newSkillHref} className="font-semibold text-brand-700 underline">
                  + New skill
                </Link>
              </div>
              <ol className="mt-2 space-y-1.5" {...listDrop("skill", section.skills.map((x) => x.id))}>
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

function ActivityRow(
  props: SectionProps & {
    activity: BoardActivity;
    shownList: BoardActivity[];
    /** "+" after this row: add a heading or text right here (U2). */
    onInsert: (kind: "heading" | "text") => void;
    /** The add form when it's open after this row. */
    insertForm: React.ReactNode;
  },
) {
  const { activity: a, shownList, section, destinations, dragged, setDragged, over, onMove, kit, onInsert, insertForm } = props;
  const note = isNote(a) ? a.note : undefined;
  // A link or file (U3): its own Edit, and Remove.
  const item = isLinkOrFile(a) ? a.note : undefined;
  const [editingLink, setEditingLink] = useState(false);
  // A heading or text being edited in place: the row isn't a drag source while typing.
  const [editingText, setEditingText] = useState(false);
  const [editingDates, setEditingDates] = useState(false);
  const [typing, setTyping] = useState(false);
  const [removing, startRemoving] = useTransition();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const remove = async () => {
    const entry = note ?? item;
    if (!entry) return;
    const what =
      a.kind === "heading" ? `the heading “${a.title}”` : a.kind === "link" ? `the link “${a.title}”` : a.kind === "file" ? `the file “${a.title}”` : "this text";
    const after = a.kind === "file" ? " The file stays in your storage until you remove it there." : "";
    if (!(await askConfirm({ message: `Remove ${what}? Students won't see it any more.${after}`, action: "Remove" }))) return;
    startRemoving(async () => {
      const r = await removeUnitNote(props.courseId, entry.noteId);
      setRemoveError(r.error ?? null);
    });
  };
  const all = section.activities.map((x) => x.activityId);
  const shown = shownList.map((x) => x.activityId);
  const step = (direction: "up" | "down") => {
    const position = stepAmong(all, shown, a.activityId, direction);
    if (position !== null) onMove("activity", a.activityId, section.id, position);
  };
  const inBrowser = useInBrowser();
  const v = a.visibility;
  const state = v.hidden ? "hidden" : v.showsAt ? "scheduled" : "shown";
  const when = (iso: string) => (inBrowser ? whenText(iso) : "on a date");
  const ticked = kit.selected.includes(a.activityId);
  return (
    <>
      <li
        draggable={!typing && !editingText && !editingLink}
        tabIndex={0}
        data-testid="unit-row"
        data-row-id={a.activityId}
        data-kind={a.kind}
        data-hidden={v.hidden ? "" : undefined}
        aria-busy={removing}
        onFocus={(e) => setTyping(e.target !== e.currentTarget && (e.target.tagName === "INPUT" || e.target.isContentEditable))}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTyping(false);
        }}
        onKeyDown={(e) => {
          // Space on a focused row starts Select and ticks it.
          if (e.key === " " && e.target === e.currentTarget) {
            e.preventDefault();
            kit.onTick(a.activityId, e.shiftKey);
          }
        }}
        onDragStart={(e) => {
          startDrag(e, a.title);
          setDragged({ kind: "activity", id: a.activityId });
        }}
        onDragEnd={() => setDragged(null)}
        className={`${a.kind === "heading" ? "unit-heading" : "unit-item"} grid cursor-grab grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 text-sm active:cursor-grabbing ${a.kind === "heading" ? "sm:grid-cols-[auto_minmax(0,1fr)_10.5rem_auto_auto]" : "sm:grid-cols-[auto_minmax(0,1fr)_9rem_auto_auto]"} lg:max-xl:grid-cols-[auto_minmax(0,1fr)_7rem_auto_auto] lg:max-xl:gap-x-2 ${
          dropLine(over, `row:${a.activityId}`)
        } ${dragged?.id === a.activityId ? "opacity-50" : ""} ${ticked ? "unit-ticked" : ""} ${v.hidden ? "border-dashed" : ""}`}
      >
        <span className="flex items-center gap-2">
          {kit.selecting && (
            <input
              type="checkbox"
              checked={ticked}
              onChange={() => {}}
              onClick={(e) => kit.onTick(a.activityId, e.shiftKey)}
              aria-label={`Select ${a.title}`}
              className="size-4"
            />
          )}
          <DragHandle />
          <span>
            <KindTag kind={a.kind} testKind={a.testKind} tile={a.kind !== "heading"} />
          </span>
        </span>
        {/* On a phone or a tablet a heading's dates go on the first line and its name below, with the whole width. */}
        <span className={`min-w-0 ${a.kind === "heading" ? "max-lg:col-span-full max-lg:row-start-2" : ""}`}>
          {note && a.kind === "heading" ? (
            <HeadingTitle courseId={props.courseId} noteId={note.noteId} title={a.title} />
          ) : note ? (
            <span className="block">
              <NoteText courseId={props.courseId} noteId={note.noteId} html={note.html} editing={editingText} onDone={() => setEditingText(false)} />
            </span>
          ) : a.kind === "link" ? (
            <a
              href={a.href}
              draggable={false}
              target="_blank"
              rel="noopener noreferrer"
              className={`text-[15px] leading-snug font-semibold hover:text-brand-700 text-slate-900`}
              data-testid="link-item"
            >
              {a.title}
              <span aria-hidden className="ml-1 text-sm font-normal">
                ↗
              </span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <Link href={a.href} draggable={false} className={`text-[15px] leading-snug font-semibold hover:text-brand-700 text-slate-900`}>
              {a.title}
            </Link>
          )}
          {a.badge && <span className="ml-2 text-xs font-medium text-slate-500">{a.badge}</span>}
          <span className="block text-xs text-slate-500" data-testid="row-detail">
            {[
              v.hidden && !a.archived ? "Hidden from students" : null,
              !v.hidden && v.only ? `Only ${v.only}` : null,
              !v.hidden && v.showsAt ? (
                <>
                  Shows <LocalTime value={v.showsAt} />
                </>
              ) : null,
              a.detail || null,
            ]
              .filter((x) => x !== null)
              .map((x, i) => (
                <span key={i}>
                  {i > 0 && " · "}
                  {x}
                </span>
              ))}
            {a.toGrade && (
              <>
                {a.detail && " · "}
                <Link href={a.toGrade.href} draggable={false} className="font-semibold whitespace-nowrap text-brand-700 underline underline-offset-2" data-testid="row-to-grade">
                  {a.toGrade.count} to grade
                </Link>
              </>
            )}
          </span>
        </span>
        {/* Placed on the first line, last column: "order-last" put it after a
            text row's Edit link, on a line of its own. */}
        <span className={`flex items-center justify-end gap-0.5 sm:col-start-5 sm:row-start-1 ${a.kind === "heading" ? "max-sm:col-start-3 max-sm:row-start-1" : ""}`}>
          {!a.archived && (
            <EyeButton
              state={state}
              label={eyeLabel(v, when)}
              onClick={() => kit.onEye(a)}
              disabled={kit.busy}
            />
          )}
          <RowMenu
            activity={a}
            kit={kit}
            noteActions={
              item
                ? [
                    { label: a.kind === "link" ? "Edit link" : "Rename file", onClick: () => setEditingLink(true) },
                    { label: a.kind === "link" ? "Remove link" : "Remove file", onClick: remove, danger: true },
                  ]
                : note
                ? [
                    a.kind === "heading"
                      ? { label: note.startsOn || note.endsOn ? "Change dates" : "Add dates", onClick: () => setEditingDates(true) }
                      : { label: "Edit text", onClick: () => setEditingText(true) },
                    { label: a.kind === "heading" ? "Remove heading" : "Remove text", onClick: remove, danger: true },
                  ]
                : []
            }
          />
        </span>
        <span className={`text-slate-600 ${a.kind === "heading" ? "max-lg:col-start-2 max-lg:row-start-1 sm:max-lg:col-span-2 lg:text-right" : "col-span-full sm:col-span-1 sm:text-right"}`}>
          {note && a.kind === "heading" ? (
            <span data-testid="heading-dates-text">{headingDates(note.startsOn, note.endsOn)}</span>
          ) : a.due ? (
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
          className={a.kind === "heading" ? "sm:max-lg:col-start-4 sm:max-lg:row-start-1" : ""}
        />
        {item && editingLink && (
          <EditLinkItem
            courseId={props.courseId}
            noteId={item.noteId}
            kind={a.kind as "link" | "file"}
            title={a.title}
            url={item.url ?? null}
            onDone={() => setEditingLink(false)}
          />
        )}
        {note && a.kind === "heading" && editingDates && (
          <HeadingDates courseId={props.courseId} noteId={note.noteId} startsOn={note.startsOn} endsOn={note.endsOn} onDone={() => setEditingDates(false)} />
        )}
        {note && a.kind === "text" && !editingText && (
          <button type="button" onClick={() => setEditingText(true)} className="col-span-full justify-self-start text-sm font-semibold text-brand-700 underline sm:col-start-2">
            Edit
          </button>
        )}
        {removeError && (
          <p role="alert" className="col-span-full text-sm text-red-700">
            {removeError}
          </p>
        )}
      </li>
      {kit.panel?.key === a.activityId && <li className="unit-plain">{kit.renderPanel()}</li>}
      <InsertHere label={a.title} onInsert={onInsert} />
      {insertForm}
    </>
  );
}

// Week by week (U5, docs/units-page-design.md §3) ------------------------------

/**
 * The unit as rows of days: each heading starts a row (its dates beside it),
 * and what follows it goes in In class, Homework and work due, or Read, watch,
 * use. The eye, the ⋯ menu and Select work as in the list; drag an item onto
 * another day to move it there. Typing (text, dates, links) stays in List.
 */
function WeekTable(props: SectionProps & { onAddDay: () => void }) {
  const { section, shown, dragged, setDragged, over, setOver, onMove } = props;
  const rows = weekRows(shown.activities.map((a) => ({ ...a, ungraded: a.kind === "video" && a.immediate })));
  const all = section.activities.map((x) => x.activityId);
  // Dropped on a day: it goes last in that day (before the next heading).
  const dropOnDay = (rowIndex: number) => {
    if (dragged?.kind !== "activity") return;
    const next = rows[rowIndex + 1]?.heading;
    const without = all.filter((id) => id !== dragged.id);
    const position = next ? without.indexOf(next.activityId) + 1 : null;
    if (next?.activityId !== dragged.id) onMove("activity", dragged.id, section.id, position);
    setDragged(null);
    setOver(null);
  };
  return (
    <div data-testid="week-view">
      <div className="week-heads hidden grid-cols-[11rem_repeat(3,minmax(0,1fr))] gap-3 px-5 py-2 sm:grid">
        <span>Day</span>
        {WEEK_COLUMNS.map((c) => (
          <span key={c.id}>{c.label}</span>
        ))}
      </div>
      <ol>
        {rows.map((row, i) => {
          const key = row.heading?.activityId ?? `lead:${keyOf(section.id)}`;
          const target = `day:${key}`;
          return (
            <li
              key={key}
              data-testid="week-row"
              onDragOver={(e) => {
                if (dragged?.kind !== "activity") return;
                e.preventDefault();
                e.stopPropagation();
                setOver(target);
              }}
              onDrop={(e) => {
                if (dragged?.kind !== "activity") return;
                e.preventDefault();
                e.stopPropagation();
                dropOnDay(i);
              }}
              className={`week-row grid gap-3 px-5 py-3 text-sm sm:grid-cols-[11rem_repeat(3,minmax(0,1fr))] ${
                over === target ? "shadow-[inset_0_0_0_3px_var(--color-gold)]" : ""
              }`}
            >
              <div className="week-day min-w-0">
                {row.heading ? (
                  <WeekDay {...props} heading={row.heading} />
                ) : (
                  <span className="font-semibold text-slate-700" data-testid="week-day-title">
                    {leadRowLabel(rows)}
                  </span>
                )}
              </div>
              {WEEK_COLUMNS.map((c) => (
                <div key={c.id} className="min-w-0" data-testid={`week-${c.id}`}>
                  <span className="text-xs font-semibold sm:hidden">{c.label}</span>
                  {row[c.id].length === 0 ? (
                    <span className="block text-slate-400 sm:mt-0.5" aria-label="Nothing">
                      —
                    </span>
                  ) : (
                    <ul className="space-y-1.5">
                      {row[c.id].map((a) => (
                        <WeekItem key={a.activityId} {...props} activity={a} />
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </li>
          );
        })}
      </ol>
      {section.id !== null && (
        <div className="border-t border-slate-100 px-5 py-2.5">
          <button type="button" onClick={props.onAddDay} className="text-sm font-semibold text-brand-700 underline" data-testid="week-add-day">
            + Add a day
          </button>
          <span className="ml-2 text-xs text-slate-500">A heading; give it dates from its ⋯ menu.</span>
        </div>
      )}
    </div>
  );
}

/** A day's heading in the week view: its title and dates, its eye, and ⋯ (Change dates). */
function WeekDay(props: SectionProps & { heading: BoardActivity }) {
  const { heading: h, kit } = props;
  const [editingDates, setEditingDates] = useState(false);
  const inBrowser = useInBrowser();
  const v = h.visibility;
  const note = h.note;
  return (
    <div>
      <div className="flex items-start justify-between gap-1">
        <span className={`font-semibold text-slate-900`} data-testid="week-day-title">
          {h.title}
        </span>
        <span className="flex shrink-0 items-center">
          <EyeButton
            state={v.hidden ? "hidden" : "shown"}
            label={eyeLabel(v, (iso) => (inBrowser ? whenText(iso) : "on a date"))}
            onClick={() => kit.onEye(h)}
            disabled={kit.busy}
          />
          <RowMenu
            activity={h}
            kit={kit}
            noteActions={note ? [{ label: note.startsOn || note.endsOn ? "Change dates" : "Add dates", onClick: () => setEditingDates(true) }] : []}
          />
        </span>
      </div>
      {note && (note.startsOn || note.endsOn) && (
        <span className="block text-xs text-slate-600" data-testid="week-day-dates">
          {headingDates(note.startsOn, note.endsOn)}
        </span>
      )}
      {v.hidden && <span className="block text-xs text-slate-500">Hidden from students</span>}
      {note && editingDates && (
        <HeadingDates courseId={props.courseId} noteId={note.noteId} startsOn={note.startsOn} endsOn={note.endsOn} onDone={() => setEditingDates(false)} />
      )}
      {kit.panel?.key === h.activityId && kit.renderPanel()}
    </div>
  );
}

/** One item in a day's column: its kind, its title (opens it), when it's due, its eye and ⋯. Drag it to another day. */
function WeekItem(props: SectionProps & { activity: BoardActivity }) {
  const { activity: a, kit, dragged, setDragged } = props;
  const inBrowser = useInBrowser();
  const v = a.visibility;
  const state = v.hidden ? "hidden" : v.showsAt ? "scheduled" : "shown";
  const ticked = kit.selected.includes(a.activityId);
  const title =
    a.kind === "text" ? (
      <span className={`line-clamp-3 text-slate-800`}>{a.title}</span>
    ) : a.kind === "link" ? (
      <a href={a.href} draggable={false} target="_blank" rel="noopener noreferrer" className={`font-medium hover:text-brand-700 text-slate-900`}>
        {a.title}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    ) : (
      <Link href={a.href} draggable={false} className={`font-medium hover:text-brand-700 text-slate-900`}>
        {a.title}
      </Link>
    );
  return (
    <li
      draggable
      data-testid="week-item"
      data-kind={a.kind}
      data-hidden={v.hidden ? "" : undefined}
      onDragStart={(e) => {
        startDrag(e, a.title);
        setDragged({ kind: "activity", id: a.activityId });
      }}
      onDragEnd={() => setDragged(null)}
      className={`cursor-grab rounded-lg border px-2.5 py-2 active:cursor-grabbing ${v.hidden ? "border-dashed border-box" : "border-itemline"} ${ticked ? "bg-gray" : "bg-white"} ${dragged?.id === a.activityId ? "opacity-50" : ""}`}
    >
      <div className="flex items-start gap-1.5">
        {kit.selecting && (
          <input
            type="checkbox"
            checked={ticked}
            onChange={() => {}}
            onClick={(e) => kit.onTick(a.activityId, e.shiftKey)}
            aria-label={`Select ${a.title}`}
            className="mt-1 size-4"
          />
        )}
        <span className="min-w-0 flex-1">
          {a.kind !== "text" && (
            <span className="mr-1.5">
              <KindTag kind={a.kind} testKind={a.testKind} />
            </span>
          )}
          {title}
          {a.due && (
            <span className="block text-xs text-slate-600">
              {a.closes ? (a.due.past ? "Closed " : "Closes ") : a.due.past ? "Was due " : "Due "}
              <LocalTime value={a.due.dueAt} dateOnly />
              {a.due.varies && " · dates vary"}
            </span>
          )}
          {v.hidden && !a.archived && <span className="block text-xs text-slate-500">Hidden from students</span>}
        </span>
        {!a.archived && (
          <EyeButton state={state} label={eyeLabel(v, (iso) => (inBrowser ? whenText(iso) : "on a date"))} onClick={() => kit.onEye(a)} disabled={kit.busy} />
        )}
        <RowMenu activity={a} kit={kit} />
      </div>
      {kit.panel?.key === a.activityId && kit.renderPanel()}
    </li>
  );
}

/** The "+" between rows (on hover or focus): add a heading or text at this spot (U2). */
function InsertHere({ label, onInsert }: { label: string; onInsert: (kind: "heading" | "text") => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pick = (kind: "heading" | "text") => {
    ref.current?.removeAttribute("open");
    onInsert(kind);
  };
  return (
    <li className="group relative h-0 list-none">
      <details ref={ref} className="absolute -top-3 left-1/2 z-[5] -translate-x-1/2">
        <summary
          aria-label={`Add a heading or text after ${label}`}
          className="flex size-6 cursor-pointer list-none items-center justify-center rounded-full border border-box bg-white text-sm font-bold text-navy opacity-0 group-hover:opacity-100 hover:bg-gray focus-visible:opacity-100 [[open]>&]:opacity-100"
        >
          +
        </summary>
        <div role="menu" className="menu paper absolute left-1/2 z-40 mt-1 w-48 -translate-x-1/2">
          <button type="button" role="menuitem" onClick={() => pick("heading")} className="menu-item">
            Heading here
          </button>
          <button type="button" role="menuitem" onClick={() => pick("text")} className="menu-item">
            Text here
          </button>
        </div>
      </details>
    </li>
  );
}

/** "Mon, Jan 12, 7:00 AM", in the viewer's zone (browser only). */
function whenText(iso: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** A row's ⋯ menu: show or hide, show to the other periods, select. */
function RowMenu({
  activity: a,
  kit,
  noteActions = [],
}: {
  activity: BoardActivity;
  kit: RowKit;
  /** A heading's or text's own items (U2). */
  noteActions?: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const item = (label: string, onClick: () => void, danger = false) => (
    <button
      type="button"
      key={label}
      role="menuitem"
      onClick={() => {
        ref.current?.removeAttribute("open");
        onClick();
      }}
      className={`menu-item ${danger ? "menu-remove" : ""}`}
    >
      {label}
    </button>
  );
  return (
    <details ref={ref} className="relative">
      <summary
        aria-label={`More for ${a.title}`}
        className="icon-button cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden"
      >
        ⋯
      </summary>
      <div role="menu" className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-72">
        {!a.archived && (a.visibility.hidden ? item("Show to students…", () => kit.onEye(a)) : item("Hide from students", () => kit.onEye(a)))}
        {!a.archived && !a.visibility.hidden && a.visibility.only && !isFlagged(a) &&
          item("Show to other periods…", () => kit.onShowMore(a))}
        {noteActions.filter((x) => !x.danger).map((x) => item(x.label, x.onClick))}
        {item(kit.selecting && kit.selected.includes(a.activityId) ? "Unselect" : "Select", () => kit.onTick(a.activityId, false))}
        {noteActions.some((x) => x.danger) && <MenuLine />}
        {noteActions.filter((x) => x.danger).map((x) => item(x.label, x.onClick, true))}
      </div>
    </details>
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
      data-row-id={k.id}
      onDragStart={(e) => {
        startDrag(e, k.title);
        setDragged({ kind: "skill", id: k.id });
      }}
      onDragEnd={() => setDragged(null)}
      className={`flex cursor-grab flex-wrap items-center justify-between gap-2 rounded-lg border bg-white px-3 py-1.5 text-sm active:cursor-grabbing ${
        k.needed > 0 && !k.archived ? "border-amber-300" : "border-itemline"
      } ${dropLine(over, `row:${k.id}`)} ${dragged?.id === k.id ? "opacity-50" : ""}`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <DragHandle />
        <span className="min-w-0">
        <Link href={k.href} draggable={false} className="font-medium text-slate-900 hover:text-brand-700">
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
/**
 * What follows the pointer: the item's name on a small card. Left to itself the
 * browser takes a picture of the row and its closed menu, which reaches over
 * the rows below, so several rows seemed to lift together.
 */
function startDrag(e: React.DragEvent, title: string) {
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", title);
  const card = document.createElement("div");
  card.className = "drag-card";
  card.textContent = title;
  document.body.append(card);
  e.dataTransfer.setDragImage(card, 14, 20);
  // The browser has its picture once this event is over.
  setTimeout(() => card.remove(), 0);
}

/** The row the pointer is on (or nearest, between rows), and which side of it a drop goes; null on the dragged row itself. */
function spotIn(list: HTMLElement, y: number, draggedId: string): { id: string; side: DropSide } | null {
  const rows = [...list.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.rowId !== undefined);
  const ids = rows.map((row) => row.dataset.rowId!);
  // Where two rows meet is between them. The rows touch, so a few pixels of each count as the gap.
  const from = ids.indexOf(draggedId);
  const above = rows.findIndex((row, i) => i < rows.length - 1 && y >= row.getBoundingClientRect().bottom - 6 && y <= rows[i + 1].getBoundingClientRect().top + 6);
  if (from >= 0 && above >= 0) {
    const id = ids[from > above ? above + 1 : above];
    const side = dropSide(ids, draggedId, id, false);
    return side && { id, side };
  }
  let nearest: { id: string; distance: number; upperHalf: boolean } | null = null;
  for (const row of rows) {
    const { top, bottom } = row.getBoundingClientRect();
    const distance = Math.max(top - y, y - bottom, 0);
    if (!nearest || distance < nearest.distance) nearest = { id: row.dataset.rowId!, distance, upperHalf: y <= (top + bottom) / 2 };
  }
  if (!nearest) return null;
  const side = dropSide(ids, draggedId, nearest.id, !nearest.upperHalf);
  return side && { id: nearest.id, side };
}

/** The gold line on the side of a row or unit where a drop would go, over the row it touches. */
const dropLine = (over: string | null, target: string) =>
  over === `${target}:before` ? "relative z-1 shadow-[0_-5px_0_0_var(--color-gold)]" : over === `${target}:after` ? "relative z-1 shadow-[0_5px_0_0_var(--color-gold)]" : "";

/** Shows that the row or unit can be dragged (the whole row is the drag source). */
function DragHandle() {
  return (
    <span aria-hidden className="select-none text-base leading-none tracking-tighter opacity-80" title="Drag to move">
      ⋮⋮
    </span>
  );
}

/**
 * ↑, ↓ and a "Move to…" menu: the keyboard way to do what dragging does. The
 * menu's units are filled in when the pointer or focus reaches it: a class
 * with 37 units and 1,200 rows would otherwise draw 44,000 options at once.
 */
function MoveControls({
  label,
  index,
  length,
  onStep,
  destinations,
  onMoveTo,
  className = "",
}: {
  label: string;
  index: number;
  length: number;
  onStep: (direction: "up" | "down") => void;
  destinations: { id: string | null; title: string }[];
  onMoveTo: (unitId: string | null) => void;
  className?: string;
}) {
  // Until the page is ready a click or a pick would do nothing: say so by being off.
  const ready = useInBrowser();
  const [filled, setFilled] = useState(false);
  const fill = () => setFilled(true);
  return (
    <span className={`col-span-full flex items-center justify-end gap-1 sm:col-span-1 ${className}`}>
      <button
        type="button"
        onClick={() => onStep("up")}
        disabled={!ready || index === 0}
        aria-label={`Move ${label} up`}
        className="icon-button"
      >
        ↑
      </button>
      <button
        type="button"
        onClick={() => onStep("down")}
        disabled={!ready || index === length - 1}
        aria-label={`Move ${label} down`}
        className="icon-button"
      >
        ↓
      </button>
      {destinations.length > 0 && (
        <select
          aria-label={`Move ${label} to another unit`}
          disabled={!ready}
          value=""
          onPointerEnter={fill}
          onPointerDown={fill}
          onFocus={fill}
          onChange={(e) => onMoveTo(e.target.value === NO_UNIT ? null : e.target.value)}
          // A long unit name would otherwise stretch the menu over the rest of the row.
          className="box-input min-h-9 w-32 px-2 text-sm max-sm:min-h-11"
        >
          <option value="" disabled>
            Move to…
          </option>
          {filled && destinations.map((d) => (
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
function AddToUnit({ courseId, section, others, newPracticeHref, newSkillHref, onMove, onAddLab, onAddVideo, onAddNote }: SectionProps & { onAddNote: (kind: AddKind) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Every item in the class is listed here, in every unit's menu, so the list
  // is only made while the menu is open (a big imported class froze otherwise).
  const [open, setOpen] = useState(false);
  const anyElsewhere = others.some((o) => o.activities.length > 0 || o.skills.length > 0);
  const elsewhere = !open ? [] : others.flatMap((o) => [
    ...o.activities.map((a) => ({
      value: `activity:${a.activityId}`,
      label: `${{ lab: "Lab", test: "Assessment", practice: "Practice", video: "Video", handin: "Hand-in", resource: "Resource", heading: "Heading", text: "Text", link: "Link", file: "File" }[a.kind]} · ${a.title} (${o.title})`,
    })),
    ...o.skills.map((k) => ({ value: `skill:${k.id}`, label: `Skill · ${k.title} (${o.title})` })),
  ]);
  const close = () => ref.current?.removeAttribute("open");
  const button = (kind: BoardActivity["kind"], label: string, hint: string | null, onClick: () => void, testId?: string) => (
    <button
      type="button"
      onClick={() => {
        close();
        onClick();
      }}
      className="menu-item"
      data-testid={testId}
    >
      <MenuWords icon={<KindIcon kind={kind} />} label={label} hint={hint} />
    </button>
  );
  const group = (title: string) => <p className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-500">{title}</p>;
  return (
    <details ref={ref} onToggle={(e) => setOpen(e.currentTarget.open)} className="group/add relative">
      <summary className="btn btn-small btn-plain cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        + Add to unit <DetailsCaret className="group-open/add:rotate-180" />
      </summary>
      <div className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-80">
        {group("Organize")}
        {button("heading", "Heading", "a title for part of the unit", () => onAddNote("heading"), "add-heading-here")}
        {button("text", "Text", "a short note in the list", () => onAddNote("text"), "add-text-here")}
        {group("Things to read or watch")}
        <NewResourceItem courseId={courseId} unitId={section.id} label="New resource here" hint="notes, a study guide, a how-to" />
        {button("file", "File", "a PDF, slides, a picture… students open", () => onAddNote("file"), "add-file-here")}
        {button("link", "Link", "a web page, opened in a new tab", () => onAddNote("link"), "add-link-here")}
        {button("video", "Video here", "a YouTube, Vimeo or video link", onAddVideo)}
        {group("Work students do")}
        <MenuLink icon={<KindIcon kind="practice" />} href={newPracticeHref} label="New practice here" />
        <NewAssessmentItem courseId={courseId} unitId={section.id} label="New assessment here" hint="a timed quiz or test" />
        <NewHandInItem courseId={courseId} unitId={section.id} label="Hand-in here" />
        {button("lab", "Lab here", "from the STEMwise catalog", onAddLab)}
        <MenuLine />
        <MenuLink icon={<SkillIcon />} href={newSkillHref} label="New skill here" />
        {open && anyElsewhere && (
          <label className="block px-3 py-2 text-sm font-semibold text-slate-900">
            Move here from elsewhere
            <select
              value=""
              onChange={(e) => {
                const [kind, id] = e.target.value.split(":");
                ref.current?.removeAttribute("open");
                onMove(kind as "activity" | "skill", id, section.id, null);
              }}
              className={`${inputClass} font-normal`}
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

function UnitMenu(props: SectionProps & { onRename: () => void; onOverview: () => void }) {
  const { courseId, section, unitIndex, unitCount, onStepUnit, onRun, onRename, onOverview } = props;
  const ref = useRef<HTMLDetailsElement>(null);
  const item = (label: string, onClick: () => void, tone = "", disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        ref.current?.removeAttribute("open");
        onClick();
      }}
      className={`menu-item ${tone}`}
    >
      {label}
    </button>
  );
  const unitId = section.id!;
  return (
    <details ref={ref} className="relative">
      <summary
        aria-label={`Options for ${section.title}`}
        className="icon-button cursor-pointer list-none text-lg font-bold [&::-webkit-details-marker]:hidden"
      >
        ⋯
      </summary>
      <div role="menu" className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-72">
        {item("Rename", onRename)}
        {item(section.overviewHtml ? "Edit overview" : "Write an overview", onOverview)}
        {item("Show the unit and everything in it", () => props.kit.onUnitShowAll(section))}
        {section.visibility === "shown"
          ? item("Hide unit from students", () => props.kit.onUnitEye(section))
          : item("Show unit to students…", () => props.kit.onUnitEye(section))}
        {section.state === "current"
          ? item("Stop marking as current", () => onRun(() => setCurrentUnit(courseId, null)))
          : item("Mark as current", () => onRun(() => setCurrentUnit(courseId, unitId)))}
        {item("Move unit up", () => onStepUnit("up"), undefined, unitIndex === 0)}
        {item("Move unit down", () => onStepUnit("down"), undefined, unitIndex === unitCount - 1)}
        <MenuLine />
        {item(
          "Delete unit",
          async () => {
            if (await askConfirm({ message: `Delete ${section.title}? Its practice, labs and skills move to No unit. Nothing is lost.`, action: "Delete unit" })) {
              onRun(() => deleteUnit(courseId, unitId));
            }
          },
          "menu-remove",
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
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={onDone} className={secondaryButtonClass}>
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

/** Select's bar (U1): Show, Hide, Set dates, Move to…, Done. */
function SelectBar({
  count,
  destinations,
  busy,
  onShow,
  onHide,
  onSetDates,
  onMoveTo,
  onDone,
  panel,
}: {
  count: number;
  destinations: { id: string | null; title: string }[];
  busy: boolean;
  onShow: () => void;
  onHide: () => void;
  onSetDates: () => void;
  onMoveTo: (unitId: string | null) => void;
  onDone: () => void;
  panel: React.ReactNode;
}) {
  const none = count === 0;
  return (
    <div role="region" aria-label="Selected items" className="sticky top-2 z-20 panel overflow-hidden shadow-lg">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <span className="mr-2 text-sm font-medium text-slate-700" aria-live="polite">
          {none ? "Tick rows to select them (Shift-click for a range)" : `${count} selected`}
        </span>
        <button type="button" onClick={onShow} disabled={none || busy} className={secondaryButtonClass}>
          Show
        </button>
        <button type="button" onClick={onHide} disabled={none || busy} className={secondaryButtonClass}>
          Hide
        </button>
        <button type="button" onClick={onSetDates} disabled={none || busy} className={secondaryButtonClass}>
          Set dates
        </button>
        <select
          aria-label="Move selected items to"
          value=""
          disabled={none || busy}
          onChange={(e) => onMoveTo(e.target.value === NO_UNIT ? null : e.target.value)}
          className="box-input max-w-full px-2 sm:max-w-72"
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
        <button type="button" onClick={onDone} className={`ml-auto ${primaryButtonClass}`}>
          Done
        </button>
      </div>
      {panel}
    </div>
  );
}

/** A hidden unit's eye: show it now, or from a date. */
function UnitShowPanel({
  title,
  busy,
  onShow,
  onCancel,
}: {
  title: string;
  busy: boolean;
  onShow: (showsAt: string | null) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [when, setWhen] = useState<"now" | "date">("now");
  const [date, setDate] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      aria-labelledby={id}
      onSubmit={(e) => {
        e.preventDefault();
        const showsAt = when === "date" ? localInputToIso(date) : null;
        if (when === "date" && !showsAt) return setProblem("Pick the date and time it shows.");
        setProblem(null);
        onShow(showsAt);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
      className="flex flex-wrap items-end gap-4 border-b border-itemline bg-gray px-5 py-4"
      data-testid="unit-show-panel"
    >
      <fieldset>
        <legend id={id} className="text-sm font-semibold text-slate-900">
          Show {title}
        </legend>
        <div className="mt-1 flex gap-4 text-sm text-slate-800">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-when`} checked={when === "now"} onChange={() => setWhen("now")} />
            Now
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${id}-when`} checked={when === "date"} onChange={() => setWhen("date")} />
            On a date…
          </label>
        </div>
      </fieldset>
      {when === "date" && (
        <label className="block w-60 text-sm font-medium text-slate-700">
          Shows on
          <input type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </label>
      )}
      <button type="submit" disabled={busy} className={primaryButtonClass}>
        Show unit
      </button>
      <button type="button" onClick={onCancel} className={secondaryButtonClass}>
        Cancel
      </button>
      <p className="basis-full text-xs text-slate-500">Students see the items in it that are shown. Hidden items stay hidden.</p>
      {problem && (
        <p role="alert" className="basis-full text-sm text-red-700">
          {problem}
        </p>
      )}
    </form>
  );
}

/** The form "+ Add" opens in place: a heading or text (U2), a link or a file (U3). */
function AddForm(props: { courseId: string; unitId: string | null; position: number | null; kind: AddKind; onDone: () => void }) {
  if (props.kind === "link") return <AddLinkItem {...props} />;
  if (props.kind === "file") return <AddFileItem {...props} />;
  return <AddNote {...props} kind={props.kind} />;
}
