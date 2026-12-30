"use client";

import { reach } from "@/app/ui/reach";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Card } from "@/app/ui/card";
import { StaysInCanvas } from "@/app/ui/course-import-left";
import { GradeSetupCard } from "@/app/ui/course-import-grades";
import { useImportFiles } from "@/app/ui/course-import-files";
import { useImportPictures } from "@/app/ui/course-import-pictures";
import { TableChoice } from "@/app/ui/course-import-table";
import { ImportNews, ImportRubrics } from "@/app/ui/course-import-extras";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { useInBrowser } from "@/app/ui/local-time";
import { SaveStatusPill, SaveStatusProvider, SavedCheck, useAutosave } from "@/app/ui/save-status";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { OverPage } from "@/app/ui/over-page";
import {
  canCome,
  countOf,
  countsSentence,
  importCounts,
  neededFiles,
  neededPictures,
  sizeText,
  noteText,
  pointsText,
  PRACTICE_MINIMUM,
  quizSkills,
  skillSizes,
  smallSkillGroups,
  type CourseContents,
  type ImportItem,
  type ImportFile,
  type ImportPicture,
} from "@/lib/canvas-course/report";
import { setupProblem, type GradeSetup } from "@/lib/canvas-course/grade-setup";
import { isTableUnit, rowOfNote } from "@/lib/canvas-course/table-choice";
import { beginCourseImport, cancelCourseImport, saveImportChoices, saveImportGrades, saveImportOptions, type ImportChoice } from "@/lib/course-import-actions";
import { fileTypesText } from "@/lib/hand-in/settings";
import type { ClassGrades } from "@/lib/course-import-data";

// Step 2: what the import will make, unit by unit. The defaults are meant to
// be right for most classes, so a teacher can read the top and click Import.
// Every change saves as it's made.

type Props = {
  courseId: string;
  importId: string;
  courseTitle: string;
  initial: ImportItem[];
  contents: CourseContents | null;
  /** What the class already has. */
  units: { id: string; title: string }[];
  skills: { id: string; title: string }[];
  /** P2: the teacher's own folder for pictures, and the pictures already got ready. */
  teacherId: string;
  pictures: Record<string, ImportPicture>;
  /** R5: the files pages use, already uploaded. */
  files: Record<string, ImportFile>;
  /** U6: "Keep what was published in Canvas", and the days a home-page table's dates move by. */
  keepPublished: boolean;
  dateShift: number;
  /** Canvas's grade setup (null: none in the file), and the class's own. */
  gradeSetup: GradeSetup | null;
  classGrades: ClassGrades;
};

const NO_UNIT = "";

export function CourseImportReview(props: Props) {
  return (
    <ToastProvider>
      <SaveStatusProvider>
        <Review {...props} />
      </SaveStatusProvider>
    </ToastProvider>
  );
}

/** A change to some items, as the database will make it. */
function applied(items: ImportItem[], { ids, set }: ImportChoice): ImportItem[] {
  const chosen = new Set(ids);
  return items.map((i) => {
    if (chosen.has(i.id)) {
      const next = { ...i };
      if (set.include !== undefined) next.include = set.include;
      if (set.title !== undefined) next.title = set.title;
      if (set.target !== undefined) next.target = set.target;
      if (set.unit_source_id !== undefined) next.unitSourceId = set.unit_source_id;
      if (set.merge_into !== undefined) {
        next.mergeInto = set.merge_into;
        next.existingId = null;
        if (set.merge_into) next.include = true;
      }
      if (set.existing_id !== undefined) {
        next.existingId = set.existing_id;
        next.mergeInto = null;
      }
      return next;
    }
    if (i.mergeInto && chosen.has(i.mergeInto)) {
      if (set.include === false) return { ...i, mergeInto: null };
      if (set.merge_into) return { ...i, mergeInto: set.merge_into };
    }
    if (set.merge_into === i.id) return { ...i, include: true };
    return i;
  });
}

function Review({ courseId, importId, courseTitle, initial, contents, units, skills, teacherId, pictures: savedPictures, files: savedFiles, keepPublished, dateShift, gradeSetup, classGrades }: Props) {
  const router = useRouter();
  const toast = useToast();
  const ready = useInBrowser();
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<"import" | "cancel" | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Changes go out together, in order; each stays here until it's saved.
  const waiting = useRef<ImportChoice[]>([]);
  const sending = useRef(0);
  const save = useAutosave<object>(async () => {
    while (waiting.current.length > 0) {
      const batch = waiting.current.slice(0, 200);
      sending.current = batch.length;
      const result = await saveImportChoices(importId, batch);
      sending.current = 0;
      if ("error" in result) return result;
      waiting.current.splice(0, batch.length);
    }
  });
  // U6: the import's two choices, saved as they change.
  const [keep, setKeep] = useState(keepPublished);
  const [shift, setShift] = useState(dateShift);
  const options = useAutosave<{ keepPublished?: boolean; dateShift?: number }>(async (v) => {
    const result = await saveImportOptions(importId, v);
    if ("error" in result) return result;
  });
  const moveDates = (days: number) => {
    setShift(days);
    options.saveNow({ keepPublished: keep, dateShift: days });
  };
  const [setup, setSetup] = useState(gradeSetup);
  const grades = useAutosave<GradeSetup>(async (v) => {
    const result = await saveImportGrades(importId, v);
    if ("error" in result) return result;
  });
  const change = (choices: ImportChoice[], typing = false) => {
    const real = choices.filter((c) => c.ids.length > 0);
    if (real.length === 0) return;
    setItems((now) => real.reduce(applied, now));
    for (const c of real) {
      const last = waiting.current[waiting.current.length - 1];
      const sameBox = typing && last && waiting.current.length > sending.current && last.set.title !== undefined && last.ids[0] === c.ids[0];
      if (sameBox) waiting.current[waiting.current.length - 1] = c;
      else waiting.current.push(c);
    }
    if (typing) save.schedule({});
    else save.saveNow({});
  };

  const sizes = useMemo(() => skillSizes(items), [items]);
  const counts = useMemo(() => importCounts(items), [items]);
  const small = useMemo(() => smallSkillGroups(items), [items]);
  const practices = items.filter((i) => i.target === "practice" && i.include);
  const notReady = practices.filter((q) => !quizSkills(q, items, sizes).ready).length;
  // A home-page table's units that no row starts aren't units.
  const unitItems = items.filter((i) => i.kind === "unit" && (i.include || !isTableUnit(i.sourceId)));
  const sections = [
    ...unitItems.map((u) => ({ key: u.sourceId, unit: u as ImportItem | null })),
    { key: NO_UNIT, unit: null },
  ].map((s) => ({
    ...s,
    quizzes: items.filter((i) => i.kind === "quiz" && (i.unitSourceId ?? NO_UNIT) === s.key),
    skills: items.filter((i) => i.kind === "skill" && (i.unitSourceId ?? NO_UNIT) === s.key),
    pages: items.filter((i) => i.kind === "page" && !forClass(i) && (i.unitSourceId ?? NO_UNIT) === s.key),
    // U6: modules' headings and links (a table's rows are in its own box).
    notes: items.filter((i) => i.kind === "note" && rowOfNote(i.sourceId) === null && (i.unitSourceId ?? NO_UNIT) === s.key),
  }));
  const front = items.find((i) => i.kind === "page" && i.role === "front" && i.table);
  const classPages = items.filter(forClass);
  const spareFiles = classPages.filter((i) => i.role === "files");
  const spareBytes = neededFiles(spareFiles.map((i) => ({ ...i, include: true }))).bytes;
  const unitTitle = new Map(unitItems.map((u) => [u.sourceId, u.title]));

  const combine = (groups: ReturnType<typeof smallSkillGroups>) => {
    const before = new Map(items.map((i) => [i.id, i]));
    change(
      groups.flatMap((g) => [
        { ids: g.ids.slice(1), set: { merge_into: g.ids[0] } },
        { ids: [g.ids[0]], set: { title: (unitTitle.get(g.unitSourceId) ?? "Mixed questions").slice(0, 200) } },
      ]),
    );
    const n = groups.reduce((sum, g) => sum + g.ids.length, 0);
    toast({
      message: `${countOf(n, "small skill")} combined into ${groups.length}.`,
      undo: () =>
        change(
          groups.flatMap((g) => [
            { ids: g.ids.slice(1), set: { merge_into: null } },
            { ids: [g.ids[0]], set: { title: before.get(g.ids[0])!.title } },
          ]),
        ),
    });
  };

  const needed = useMemo(() => neededPictures(items), [items]);
  const pictures = useImportPictures({ importId, teacherId, needed, saved: savedPictures });
  const neededForPages = useMemo(() => neededFiles(items), [items]);
  const files = useImportFiles({ importId, needed: neededForPages.paths, bytes: neededForPages.bytes, saved: savedFiles });

  const unsaved = [save.state, options.state, grades.state].some((state) => state === "saving" || state === "error" || state === "failed");
  const nothing = !items.some((i) => i.include);
  const gradesProblem = setup ? setupProblem(setup, classGrades.categories) : null;
  const blank = items.some((i) => i.title.trim() === "");

  return (
    <fieldset disabled={!ready || busy !== null} className="min-w-0 space-y-6" aria-busy={!ready || busy !== null}>
      <legend className="sr-only">What to import</legend>
      <div className="sticky top-0 z-10 panel bg-gray px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-slate-900">{courseTitle}</p>
            <p className="text-slate-600" data-testid="import-counts">
              {countsSentence(counts)}
            </p>
            {pictures.view}
            {files.view}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SaveStatusPill audience="Only you can see this" ready={ready} />
            <button
              type="button"
              className={primaryButtonClass}
              disabled={unsaved || nothing || blank || gradesProblem !== null || !pictures.done || !files.done}
              onClick={async () => {
                setBusy("import");
                setError(null);
                const result = await beginCourseImport(courseId, importId);
                if ("error" in result) {
                  setError(result.error);
                  setBusy(null);
                  return;
                }
                void fetch(`/api/course-imports/${importId}`, { method: "POST", keepalive: true }).catch(() => {});
                router.refresh();
              }}
            >
              {busy === "import" ? "Starting…" : !pictures.done ? "Getting pictures ready…" : !files.done ? "Getting files ready…" : "Import"}
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        {save.state === "failed" && <SavedCheck state={save.state} error={save.error} className="mt-2 block" />}
        {grades.state === "failed" && <SavedCheck state={grades.state} error={grades.error} className="mt-2 block" />}
        {gradesProblem && <p className="mt-2 text-sm font-medium text-red-700">{gradesProblem}</p>}
        {options.state === "failed" && <SavedCheck state={options.state} error={options.error} className="mt-2 block" />}
        <OverPage />
      </div>

      <p className="text-sm text-slate-600">
        This is what STEMwise suggests. Change anything, or just click Import.{" "}
        {keep
          ? "What students could see in Canvas is shown. Practice, assessments and hand-ins arrive hidden until you show them."
          : "Everything arrives hidden, so students see nothing until you show it."}
      </p>

      <Card title="Who sees it" description="You can show or hide anything later from Units.">
        <fieldset className="space-y-2 px-5 py-4 text-sm text-slate-700" data-testid="import-visibility">
          <legend className="sr-only">Who sees it</legend>
          {[
            { value: false, label: "Everything starts hidden (recommended)", help: "Students see nothing until you show it." },
            {
              value: true,
              label: "Keep what was published in Canvas",
              help: "Units, headings, links and pages students could see in Canvas are shown. Practice, assessments and hand-ins still arrive hidden: you pick periods and a due date when you show them.",
            },
          ].map((o) => (
            <label key={String(o.value)} className="flex items-start gap-3">
              <input
                type="radio"
                name="import-visibility"
                checked={keep === o.value}
                onChange={() => {
                  setKeep(o.value);
                  options.saveNow({ keepPublished: o.value, dateShift: shift });
                }}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
              />
              <span>
                <span className="font-medium text-slate-900">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Card>

      {setup && (
        <GradeSetupCard
          setup={setup}
          items={items}
          has={classGrades}
          dateShift={shift}
          suggestedShift={contents?.dateShift ?? 0}
          tableShift={Boolean(front?.table?.rows.some((r) => r.startsOn)) && unitItems.some((u) => u.include && isTableUnit(u.sourceId))}
          onChange={(next, typing = false) => {
            setSetup(next);
            if (setupProblem(next, classGrades.categories)) return;
            if (typing) grades.schedule(next);
            else grades.saveNow(next);
          }}
          onDateShift={moveDates}
          change={change}
        />
      )}

      {front?.table && (
        <TableChoice
          items={items}
          plan={front.table}
          change={change}
          dateShift={shift}
          suggestedShift={contents?.dateShift ?? 0}
          schoolYear={front.table.schoolYear}
          onDateShift={moveDates}
        />
      )}

      {notReady > 0 && (
        <Card title={`${countOf(notReady, "practice", "practices")} can't be assigned yet`}>
          <div className="space-y-3 px-5 py-4 text-sm text-slate-700">
            <p>
              STEMwise needs {PRACTICE_MINIMUM} questions in each skill a practice uses, and many Canvas banks are smaller. You can combine small
              banks now, or import as it is and add questions later.
            </p>
            {small.length > 0 && (
              <div>
                <button type="button" className={secondaryButtonClass} onClick={() => combine(small)}>
                  Combine the small skills in each unit
                </button>
                <p className="mt-1.5 text-slate-500">
                  {countOf(small.reduce((n, g) => n + g.ids.length, 0), "small skill")} would become {small.length}, named after their units.
                  Practice then mixes their questions, and results show one skill instead of many.
                </p>
              </div>
            )}
          </div>
        </Card>
      )}

      {classPages.length > 0 && (
        <Card title="For the whole class" description="Pinned to the top of the class page, or the Syllabus tab.">
          <ul className="divide-y divide-slate-100" data-testid="import-class-pages">
            {classPages.map((p) => (
              <PageRow key={p.id} page={p} change={change} />
            ))}
          </ul>
          {spareFiles.length > 0 && (
            <label className="flex items-start gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-700">
              <input
                type="checkbox"
                data-testid="import-leave-out-files"
                checked={spareFiles.every((f) => !f.include)}
                onChange={(e) => change([{ ids: spareFiles.map((f) => f.id), set: { include: !e.target.checked } }])}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
              />
              <span>
                Leave out files nothing uses
                <span className="block text-xs text-slate-500">
                  {countOf(spareFiles.reduce((n, f) => n + f.files.length, 0), "file")} ({sizeText(spareBytes)}) that no page links to. They count toward your
                  storage.
                </span>
              </span>
            </label>
          )}
        </Card>
      )}

      <div className="space-y-3">
        {sections.map((s) => {
          if (!s.unit && s.quizzes.length === 0 && s.skills.length === 0 && s.pages.length === 0 && s.notes.length === 0) return null;
          const name = s.unit ? s.unit.title : unitItems.length ? "Not in a module" : "No unit";
          const isOpen = open[s.key] ?? false;
          const inside = [...s.quizzes, ...s.skills, ...s.pages, ...s.notes, ...items.filter((i) => i.kind === "note" && rowOfNote(i.sourceId) !== null && i.unitSourceId === s.key)];
          const group = small.find((g) => g.unitSourceId === s.key);
          const on = inside.filter((i) => i.include);
          const summary = countsSentence({ units: 0, ...pick(importCounts(on)) });
          return (
            <section key={s.key || "none"} className="panel" aria-label={name} data-testid="import-unit">
              <div className="flex items-center gap-3 px-4 py-3">
                {s.unit && (
                  <input
                    type="checkbox"
                    aria-label={`Import ${name}`}
                    checked={s.unit.include}
                    onChange={(e) =>
                      change([
                        { ids: [s.unit!.id], set: { include: e.target.checked } },
                        // Everything in it goes along; what can't come over stays out.
                        { ids: inside.filter((i) => !e.target.checked || canCome(i)).map((i) => i.id), set: { include: e.target.checked } },
                      ])
                    }
                    className="size-4 shrink-0 accent-brand-600"
                  />
                )}
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [s.key]: !isOpen }))}
                  className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-left"
                >
                  <span className={`font-semibold ${s.unit && !s.unit.include ? "text-slate-500 line-through" : "text-slate-900"}`}>
                    <span aria-hidden className="mr-1.5 inline-block text-slate-400">
                      {isOpen ? "▾" : "▸"}
                    </span>
                    {name}
                  </span>
                  <span className="text-sm text-slate-500">{summary}</span>
                </button>
              </div>
              {isOpen && (
                <div className="space-y-4 border-t border-slate-100 px-4 py-4">
                  {s.unit && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <NameBox item={s.unit} label="Unit name" max={120} onChange={(title) => change([{ ids: [s.unit!.id], set: { title } }], true)} />
                      {units.length > 0 && (
                        <label className="text-sm text-slate-700">
                          Goes in
                          <select
                            className={inputClass}
                            value={s.unit.existingId ?? ""}
                            onChange={(e) => change([{ ids: [s.unit!.id], set: { existing_id: e.target.value || null } }])}
                          >
                            <option value="">A new unit</option>
                            {units.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.title} (already in this class)
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                  {s.quizzes.length > 0 && (
                    <Rows title="Quizzes">
                      {s.quizzes.map((q) => (
                        <QuizRow key={q.id} quiz={q} items={items} sizes={sizes} change={change} />
                      ))}
                    </Rows>
                  )}
                  {s.skills.length > 0 && (
                    <Rows
                      title="Question banks"
                      action={
                        group && (
                          <button type="button" className={secondaryButtonClass} onClick={() => combine([group])}>
                            Combine {group.ids.length} small skills
                          </button>
                        )
                      }
                    >
                      {s.skills.map((k) => (
                        <SkillRow key={k.id} skill={k} near={s.skills} items={items} size={sizes.get(k.id) ?? 0} existing={skills} change={change} />
                      ))}
                    </Rows>
                  )}
                  {s.pages.length > 0 && (
                    <Rows title="Pages and assignments">
                      {s.pages.map((p) => (
                        <PageRow key={p.id} page={p} change={change} units={unitItems} />
                      ))}
                    </Rows>
                  )}
                  {s.notes.length > 0 && (
                    <Rows title="Headings and links">
                      {s.notes.map((n) => (
                        <NoteRow key={n.id} note={n} change={change} />
                      ))}
                    </Rows>
                  )}
                  {s.unit && isTableUnit(s.unit.sourceId) && (
                    <p className="text-sm text-slate-500">Made from your home page&rsquo;s table: its rows&rsquo; headings, words and links come too.</p>
                  )}
                  {inside.length === 0 && <p className="text-sm text-slate-500">Nothing in this module can come over.</p>}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <ImportRubrics items={items} change={change} />
      <ImportNews items={items} change={change} />

      <Card title="What stays in Canvas" description="STEMwise can't bring these over yet. You'll have this list in the report too.">
        <StaysInCanvas items={items} contents={contents} withGrades={setup !== null} />
      </Card>

      <div className="text-sm text-slate-600">
        {canceling ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>Cancel this import? Nothing has been added to your class.</span>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={async () => {
                setBusy("cancel");
                const result = await reach(cancelCourseImport(courseId, importId));
                if ("error" in result) {
                  setError(result.error);
                  setBusy(null);
                } else router.refresh();
              }}
            >
              {busy === "cancel" ? "Canceling…" : "Yes, cancel it"}
            </button>
            <button type="button" className={secondaryButtonClass} onClick={() => setCanceling(false)}>
              Keep reviewing
            </button>
          </div>
        ) : (
          <button type="button" className="font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900" onClick={() => setCanceling(true)}>
            Cancel this import
          </button>
        )}
      </div>
    </fieldset>
  );
}

const pick = ({ skills, practice, assessments, handIns, videos, resources }: { skills: number; practice: number; assessments: number; handIns: number; videos: number; resources: number }) => ({
  skills,
  practice,
  assessments,
  handIns,
  videos,
  resources,
});

/** The front page, the syllabus and the class's spare files: not in a unit. */
const forClass = (i: ImportItem) => i.kind === "page" && (i.role === "front" || i.role === "syllabus" || i.sourceId === "files:class");

const ROLE_NAMES: Record<string, string> = {
  page: "Page",
  front: "Front page",
  assignment: "Assignment",
  syllabus: "Syllabus",
  files: "Files",
  video: "Video",
};

function PageRow({ page, change, units = [] }: { page: ImportItem; change: Change; units?: ImportItem[] }) {
  const role = page.role ?? "page";
  const movable = (role === "page" || role === "assignment" || role === "video") && units.length > 0;
  // A Canvas assignment: a hand-in, or instructions to read. One that was a Studio video: a video lesson, or instructions.
  const choice = page.target !== null && role !== "video";
  const g = page.grade;
  return (
    <li className="px-3 py-3" data-testid="import-page">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Import ${page.canvasTitle}`}
          checked={page.include}
          onChange={(e) => change([{ ids: [page.id], set: { include: e.target.checked } }])}
          className={`${role === "syllabus" ? "mt-0.5" : "mt-8"} size-4 shrink-0 accent-brand-600`}
        />
        <div className="min-w-0 flex-1">
          {role === "syllabus" ? (
            <p className="text-sm font-medium text-slate-900">Syllabus</p>
          ) : (
            <div className={choice && movable ? "grid gap-3 sm:grid-cols-[1fr_10rem_14rem]" : movable ? "grid gap-3 sm:grid-cols-[1fr_14rem]" : choice ? "grid gap-3 sm:grid-cols-[1fr_10rem]" : undefined}>
              <NameBox item={page} label={`${ROLE_NAMES[role]} name`} max={200} onChange={(title) => change([{ ids: [page.id], set: { title } }], true)} />
              {choice && (
                <label className="text-sm text-slate-700">
                  Becomes
                  <select
                    className={inputClass}
                    value={page.target ?? "resource"}
                    onChange={(e) => change([{ ids: [page.id], set: { target: e.target.value as "hand_in" | "resource" | "video" } }])}
                  >
                    {page.studio ? <option value="video">Video</option> : <option value="hand_in">Hand-in</option>}
                    <option value="resource">Resource</option>
                  </select>
                </label>
              )}
              {movable && (
                <label className="text-sm text-slate-700">
                  Put in unit
                  <select
                    className={inputClass}
                    value={page.unitSourceId ?? ""}
                    onChange={(e) => change([{ ids: [page.id], set: { unit_source_id: e.target.value || null } }])}
                  >
                    <option value="">No unit</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.sourceId}>
                        {u.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <Notes item={page}>
            <p>
              {role === "syllabus"
                ? "Goes in the class's Syllabus tab, as a draft."
                : role === "files"
                  ? `A resource listing ${countOf(page.files.length, "file")} (${sizeText(page.files.reduce((n, f) => n + f.bytes, 0))}).`
                  : page.target === "video"
                    ? "A video lesson that needs its video. You can't assign it until you add one."
                  : page.target === "hand_in"
                    ? `A hand-in${(g?.points ?? 0) > 0 ? ` worth ${pointsText(g!.points!)}` : ""}${page.files.length ? `, with ${countOf(page.files.length, "file")}` : ""}.${
                        g?.handsIn === "paper" ? " On paper or in class in Canvas: type its scores in Grades, or let students send a photo." : ""
                      }${g?.fileTypes ? ` Takes ${fileTypesText(g.fileTypes).replace(/^Photos/, "photos")}, as in Canvas.` : ""}`
                  : `Becomes a draft resource${page.files.length ? `, with ${countOf(page.files.length, "file")}` : ""}.`}
            </p>
          </Notes>
        </div>
      </div>
    </li>
  );
}

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/** U6: a module's heading or link. */
function NoteRow({ note, change }: { note: ImportItem; change: Change }) {
  return (
    <li className="px-3 py-2.5" data-testid="import-note">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={note.include}
          onChange={(e) => change([{ ids: [note.id], set: { include: e.target.checked } }])}
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
        />
        <span className="min-w-0">
          <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">{note.note === "link" ? "Link" : note.note === "text" ? "Text" : "Heading"}</span>
          <span className="font-medium text-slate-900">{note.title}</span>
          {note.note === "link" && <span className="text-slate-500"> · {hostOf(note.url)}</span>}
          <Notes item={note} />
        </span>
      </label>
    </li>
  );
}

function Rows({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
        {action}
      </div>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{children}</ul>
    </div>
  );
}

export function NameBox({ item, label, max, onChange }: { item: ImportItem; label: string; max: number; onChange: (title: string) => void }) {
  const [text, setText] = useState(item.title);
  const [known, setKnown] = useState(item.title);
  // Changed elsewhere (combining, Undo).
  if (known !== item.title) {
    setKnown(item.title);
    setText(item.title);
  }
  return (
    <label className="block min-w-0 text-sm text-slate-700">
      {label}
      <input
        className={inputClass}
        value={text}
        maxLength={max}
        onChange={(e) => {
          setText(e.target.value);
          // An empty box waits for a name: the old one stays until then.
          if (e.target.value.trim()) {
            setKnown(e.target.value);
            onChange(e.target.value);
          }
        }}
        onBlur={() => {
          if (!text.trim()) setText(item.title);
        }}
      />
      {!text.trim() && <span className="text-xs font-medium text-red-700">Type a name, or leave the box to keep the old one.</span>}
    </label>
  );
}

export function Notes({ item, children }: { item: ImportItem; children?: React.ReactNode }) {
  const notes = item.notes.map(noteText).filter((n) => n !== null);
  const left = item.skipped.length;
  if (notes.length === 0 && left === 0 && !children) return null;
  return (
    <div className="mt-1.5 space-y-0.5 text-xs text-slate-600">
      {children}
      {notes.map((n) => (
        <p key={n.text}>{n.text}</p>
      ))}
      {left > 0 && <p>{countOf(left, "question")} can&rsquo;t come over yet.</p>}
    </div>
  );
}

export type Change = (choices: ImportChoice[], typing?: boolean) => void;

function QuizRow({ quiz, items, sizes, change }: { quiz: ImportItem; items: ImportItem[]; sizes: Map<string, number>; change: Change }) {
  const empty = !canCome(quiz);
  const skills = quizSkills(quiz, items, sizes);
  return (
    <li className="px-3 py-3" data-testid="import-quiz">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Import ${quiz.canvasTitle}`}
          checked={quiz.include}
          disabled={empty}
          onChange={(e) => change([{ ids: [quiz.id], set: { include: e.target.checked } }])}
          className="mt-8 size-4 shrink-0 accent-brand-600"
        />
        <div className="min-w-0 flex-1">
          <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
            <NameBox item={quiz} label="Name" max={200} onChange={(title) => change([{ ids: [quiz.id], set: { title } }], true)} />
            <label className="text-sm text-slate-700">
              Becomes
              <select
                className={inputClass}
                value={quiz.target ?? "assessment"}
                disabled={empty}
                onChange={(e) => change([{ ids: [quiz.id], set: { target: e.target.value as "practice" | "assessment" } }])}
              >
                <option value="practice">Practice</option>
                <option value="assessment">Assessment</option>
              </select>
            </label>
          </div>
          <Notes item={quiz}>
            {!empty && <p>{countOf(quiz.questions, "question")} in Canvas.</p>}
            {!empty && quiz.include && quiz.target === "practice" && skills.lacking > 0 && (
              <p className="font-medium text-amber-800">
                {skills.count === 1 ? "Its skill has" : `${skills.lacking} of its ${skills.count} skills ${skills.lacking === 1 ? "has" : "have"}`} fewer
                than {PRACTICE_MINIMUM} questions, so you can&rsquo;t assign it yet.
              </p>
            )}
          </Notes>
        </div>
      </div>
    </li>
  );
}

function SkillRow({
  skill,
  near,
  items,
  size,
  existing,
  change,
}: {
  skill: ImportItem;
  /** The skills in the same unit: the ones it can be combined with. */
  near: ImportItem[];
  items: ImportItem[];
  size: number;
  existing: { id: string; title: string }[];
  change: Change;
}) {
  const into = skill.mergeInto ? items.find((i) => i.id === skill.mergeInto) : undefined;
  const heads = near.filter((k) => k.id !== skill.id && !k.mergeInto && k.include && k.questions > 0);
  const place = into ? `m:${into.id}` : skill.existingId ? `e:${skill.existingId}` : "new";
  return (
    <li className="px-3 py-3" data-testid="import-skill">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Import ${skill.canvasTitle}`}
          checked={skill.include}
          disabled={skill.questions === 0}
          onChange={(e) => change([{ ids: [skill.id], set: { include: e.target.checked } }])}
          className="mt-8 size-4 shrink-0 accent-brand-600"
        />
        <div className="min-w-0 flex-1">
          <div className="grid gap-3 sm:grid-cols-[1fr_15rem]">
            {into || skill.existingId ? (
              <p className="self-center text-sm text-slate-900">{skill.canvasTitle}</p>
            ) : (
              <NameBox item={skill} label="Skill name" max={200} onChange={(title) => change([{ ids: [skill.id], set: { title } }], true)} />
            )}
            {skill.questions > 0 && (
              <label className="min-w-0 text-sm text-slate-700">
                Goes in
                <select
                  className={inputClass}
                  value={place}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "new") change([{ ids: [skill.id], set: skill.existingId ? { existing_id: null } : { merge_into: null } }]);
                    else if (v.startsWith("m:")) change([{ ids: [skill.id], set: { merge_into: v.slice(2) } }]);
                    else change([{ ids: [skill.id], set: { existing_id: v.slice(2) } }]);
                  }}
                >
                  <option value="new">A skill of its own</option>
                  {(heads.length > 0 || into) && (
                    <optgroup label="Combine with">
                      {into && !heads.includes(into) && <option value={`m:${into.id}`}>{into.title}</option>}
                      {heads.map((k) => (
                        <option key={k.id} value={`m:${k.id}`}>
                          {k.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {existing.length > 0 && (
                    <optgroup label="Already in this class">
                      {existing.map((k) => (
                        <option key={k.id} value={`e:${k.id}`}>
                          {k.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            )}
          </div>
          <Notes item={skill}>
            {skill.questions > 0 && (
              <p>
                {countOf(skill.questions, "question")}
                {!into && size > skill.questions && `, ${size} with the ones combined into it`}.
                {!into && !skill.existingId && size < PRACTICE_MINIMUM && ` Practice needs ${PRACTICE_MINIMUM}.`}
              </p>
            )}
            {skill.existingId && <p>They arrive as drafts, so nothing students practice changes.</p>}
          </Notes>
        </div>
      </div>
    </li>
  );
}
