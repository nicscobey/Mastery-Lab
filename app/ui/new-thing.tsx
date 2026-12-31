"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { useTransition } from "@/app/ui/use-transition";
import { AddVideoPanel } from "@/app/ui/add-video";
import { DetailsCaret } from "@/app/ui/caret";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LibraryIcon } from "@/app/ui/icons";
import { KindIcon } from "@/app/ui/kind-tag";
import { LabPicker } from "@/app/ui/lab-picker";
import { MaterialIcon } from "@/app/ui/material-icon";
import { MenuLine, MenuWords } from "@/app/ui/menu";
import { AddNotes } from "@/app/ui/notes-files";
import { useToast } from "@/app/ui/toast";
import { AddFileItem, AddLinkItem } from "@/app/ui/unit-links";
import { addAssessment } from "@/lib/assessment-actions";
import { addHandIn } from "@/lib/hand-in-actions";
import type { LabInfo } from "@/lib/labs/registry";
import { copyInPath, courseImportPath, libraryPath, newClassNewsPath, newPracticePath, newSkillPath, rubricsPath } from "@/lib/paths";
import { newResource } from "@/lib/resource-actions";
import { createUnit, type UnitState } from "@/lib/unit-actions";
import { isLesson } from "@/lib/lessons/kind";

// "+ New" on Units and Materials (docs/materials-design.md §4): the same menu
// in both. "Goes in" starts with the unit being taught, so a new thing isn't
// left outside the units by accident, and the page says where it went.

/** What adding things in a class takes. */
export type NewSetup = {
  courseId: string;
  /** In order; `current` is the one being taught. */
  units: { id: string; title: string; current: boolean }[];
  /** The STEMwise labs and lessons, for the lab picker. */
  catalog: LabInfo[];
  /** The class's subject: the picker shows its labs first (decision 9). */
  subject: string;
  /** The class's live periods, for the picker's Assign now. */
  periods: { id: string; label: string }[];
  /** For a graded lab's category in the picker's Assign now. */
  gradeCategories: { categories: { id: string; name: string }[]; labDefault: string | null };
  /** The teacher has another class with something in it: "Copy in a past class" can bring it here. */
  canCopy: boolean;
  /** The tab this is on, for the way back from the library. */
  tab: "units" | "materials";
};

/** What's being added on this page, and to which unit (null = No unit). The rest open on a page of their own. */
export type Adding = { what: "lesson" | "lab" | "video" | "notes" | "file" | "link" | "unit"; unitId: string | null };

const NONE = "none";

export function NewThingMenu({ setup, onAdd }: { setup: NewSetup; onAdd: (adding: Adding) => void }) {
  const { courseId, units } = setup;
  const ref = useRef<HTMLDetailsElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const current = units.find((u) => u.current)?.id ?? NONE;
  // A unit deleted since it was chosen: back to the one being taught.
  const goesIn = chosen !== null && (chosen === NONE || units.some((u) => u.id === chosen)) ? chosen : current;
  const unitId = goesIn === NONE ? null : goesIn;
  const here = (what: Adding["what"], icon: React.ReactNode, label: string, hint?: string, testId?: string) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        ref.current?.removeAttribute("open");
        onAdd({ what, unitId });
      }}
      className="menu-item"
      data-testid={testId}
    >
      <MenuWords icon={icon} label={label} hint={hint} />
    </button>
  );
  return (
    <details ref={ref} className="group relative">
      <summary className={`${primaryButtonClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
        + New <DetailsCaret />
      </summary>
      <div className="menu menu-sheet paper absolute right-0 z-40 mt-2 w-80">
        {units.length > 0 && (
          <label className="block border-b border-itemline px-3 pt-2 pb-3 text-sm font-semibold text-navy">
            Goes in
            <select value={goesIn} onChange={(e) => setChosen(e.target.value)} className="box-input mt-1 block w-full px-2 font-normal" data-testid="goes-in">
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
              <option value={NONE}>No unit</option>
            </select>
          </label>
        )}
        <div role="menu" aria-label="New">
          <LibraryMenuLink courseId={courseId} unitId={unitId} from={setup.tab} />
          <MenuLink icon={<KindIcon kind="practice" />} href={newPracticePath(courseId, unitId)} label="Practice" hint="until proficient" />
          <NewAssessmentItem courseId={courseId} unitId={unitId} label="Assessment" hint="a timed quiz or test" />
          <NewHandInItem courseId={courseId} unitId={unitId} label="Hand-in" />
          {here("lesson", <KindIcon kind="lesson" />, "Lesson", "teaches, practices and checks a topic")}
          {here("lab", <KindIcon kind="lab" />, "Lab", "from the STEMwise catalog")}
          {here("video", <KindIcon kind="video" />, "Video", "a YouTube, Vimeo or video link", "new-video")}
          {here("notes", <KindIcon kind="notes" />, "Notes", "slides, a handout, an answer key, videos", "new-notes")}
          <NewResourceItem courseId={courseId} unitId={unitId} label="Resource" hint="a study guide, a how-to" />
          {here("file", <KindIcon kind="file" />, "File", "a PDF, slides, a picture… students open")}
          {here("link", <KindIcon kind="link" />, "Link", "a web page, opened in a new tab")}
          <MenuLink icon={<MaterialIcon kind="skill" />} href={newSkillPath(courseId, unitId)} label="Skill" hint="with its questions" />
          <MenuLine />
          {here("unit", <StackIcon />, "Unit")}
          <MenuLink icon={<MaterialIcon kind="rubric" />} href={rubricsPath(courseId)} label="Rubrics" hint="make, change or share them; they don’t go in units" />
          <MenuLink icon={<MaterialIcon kind="news" />} href={newClassNewsPath(courseId)} label="Class news" hint="a message to students; it doesn’t go in units" />
          {setup.canCopy && <MenuLink icon={<CopyIcon />} href={copyInPath(courseId)} label="Copy in a past class" hint="all of it, or some units" />}
          <MenuLink icon={<ImportIcon />} href={courseImportPath(courseId)} label="Import a Canvas course" />
        </div>
      </div>
    </details>
  );
}

/** What "+ New" adds without leaving the page. */
export function AddPanel({
  setup,
  adding,
  itemsIn,
  onDone,
  onSay,
}: {
  setup: NewSetup;
  adding: Adding;
  /** A unit's items in order, for a video's "Where it goes". */
  itemsIn: (unitId: string | null) => { title: string }[];
  onDone: () => void;
  /** Where the page shows its own messages (Units), so there's one at a time. */
  onSay?: (message: string) => void;
}) {
  const toast = useToast();
  const say = onSay ?? ((message: string) => toast({ message }));
  const { courseId } = setup;
  const { what, unitId } = adding;
  const unitTitle = setup.units.find((u) => u.id === unitId)?.title ?? "No unit";
  const added = (name: string, more = "") => say(`${unitId ? `“${name}” is in ${unitTitle}, hidden from students.` : `“${name}” is in Materials, in no unit, hidden from students.`}${more}`);
  const spot = { courseId, unitId, onDone };
  const key = `${what}-${unitId ?? NONE}`;
  if (what === "unit") return <NewUnitForm courseId={courseId} onDone={onDone} onAdded={(title) => say(`Added ${title} to Units.`)} />;
  if (what === "lab" || what === "lesson") {
    return <LabPicker key={key} {...spot} lessons={what === "lesson"} unitTitle={unitTitle} catalog={setup.catalog.filter((l) => isLesson(l.id) === (what === "lesson"))} subject={setup.subject} periods={setup.periods} gradeCategories={setup.gradeCategories} onAdded={added} />;
  }
  if (what === "video") return <AddVideoPanel key={key} {...spot} unitTitle={unitTitle} items={itemsIn(unitId)} />;
  if (what === "notes") return <AddNotes key={key} {...spot} unitTitle={unitTitle} onAdded={added} />;
  return (
    <div className="panel overflow-hidden">
      <p className="px-5 pt-3 text-sm text-slate-600">
        Goes in: <span className="font-semibold text-slate-900">{unitTitle}</span>
      </p>
      {what === "file" ? <AddFileItem key={key} {...spot} position={null} onAdded={added} /> : <AddLinkItem key={key} {...spot} position={null} onAdded={added} />}
    </div>
  );
}

/** Makes a draft assessment here and opens it (no New page: docs/one-page-builder-design.md §3). */
export function NewAssessmentItem({ courseId, unitId, label, hint }: { courseId: string; unitId: string | null; label: string; hint: string }) {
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
export function NewHandInItem({ courseId, unitId, label }: { courseId: string; unitId: string | null; label: string }) {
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
        <MenuWords icon={<KindIcon kind="handin" />} label={pending ? "Making it…" : label} hint={pending ? null : "online, on paper or in class"} />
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
export function NewResourceItem({ courseId, unitId, label, hint }: { courseId: string; unitId: string | null; label: string; hint: string }) {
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

/** The first line of a menu that adds things: STEMwise's own, ready to use. */
export function LibraryMenuLink({ courseId, unitId, from }: { courseId: string; unitId: string | null; from: "units" | "materials" }) {
  return <MenuLink icon={<LibraryIcon className="size-5 shrink-0" />} href={libraryPath({ courseId, unit: unitId, from })} label="Look in the library" hint="lessons and labs from STEMwise" />;
}

/** The same, beside + New. On a phone it's only in the menu: there's no room for both. */
export function LibraryButton({ setup }: { setup: NewSetup }) {
  return (
    <Link href={libraryPath({ courseId: setup.courseId, unit: setup.units.find((u) => u.current)?.id ?? null, from: setup.tab })} className={`${secondaryButtonClass} max-sm:hidden`}>
      Look in the library
    </Link>
  );
}

export function MenuLink({ href, label, hint, icon }: { href: string; label: string; hint?: string; icon: React.ReactNode }) {
  return (
    <Link href={href} role="menuitem" className="menu-item">
      <MenuWords icon={icon} label={label} hint={hint} />
    </Link>
  );
}

const line = { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", className: "size-5 shrink-0", "aria-hidden": true } as const;


/** A unit: a stack of sheets. */
function StackIcon() {
  return (
    <svg {...line}>
      <path d="M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3" />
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

function NewUnitForm({ courseId, onDone, onAdded }: { courseId: string; onDone: () => void; onAdded: (title: string) => void }) {
  const id = useId();
  const [state, action, pending] = useActionState(async (previous: UnitState, formData: FormData) => {
    const result = await createUnit(courseId, previous, formData);
    if (result?.saved) {
      onAdded(String(formData.get("title") ?? "").trim());
      onDone();
    }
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
