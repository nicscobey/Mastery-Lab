"use client";

import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { AssignButton, MissingDue, useAssignedToast } from "@/app/ui/assign-button";
import { askConfirm } from "@/app/ui/confirm";
import { GradeCategoryRow, PICK_CATEGORY, SemesterRow, type CategoryChoice } from "@/app/ui/item-grading";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { DateTimeInput } from "@/app/ui/assessment-periods";
import { ChoiceField, instructionsSpec, NotDefault, Row } from "@/app/ui/assessment-settings";
import { BuilderShell } from "@/app/ui/builder-shell";
import { FileTypesField } from "@/app/ui/hand-in/file-types-field";
import { holdFor, plainSpec, settingSpec, useHold, useOpenWork, type Hold } from "@/app/ui/open-work";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { ConfirmDatesRow, useWorkDates } from "@/app/ui/confirm-dates";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import type { ItemSemester } from "@/lib/semester-data";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { instructionsHasContent } from "@/lib/instructions";
import { useToast } from "@/app/ui/toast";
import type { TabStatus } from "@/lib/assessment-page";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { assignHandIn, releaseHandInResults, saveHandIn, saveHandInPeriod, saveHandInResultsRelease, setHandInStudentDue } from "@/lib/hand-in-actions";
import type { HandInPeriodRow, HandInRelease, HandInStudentRow, ResultsReleaseChoice, TeacherHandIn } from "@/lib/hand-in-data";
import { num } from "@/lib/grader";
import { DOWNLOAD_FAILED, periodZip, safeFileName, saveFile } from "@/lib/hand-in/download";
import { periodZipDataAction } from "@/lib/grader-actions";
import { graderPath } from "@/lib/paths";
import {
  fileTypesText,
  HAND_IN_TAB_LABELS,
  HAND_IN_TABS,
  handInStatusTag,
  pointsText,
  settingsSummary,
  SHARPNESS_HINTS,
  SHARPNESS_LABELS,
  sameFileTypes,
  type FileType,
  type HandInTab,
  type RubricRow,
  type SharpnessChoice,
} from "@/lib/hand-in/settings";

// A hand-in's page (docs/hand-in-grader-calendar-design.md, Part 1):
// Instructions · Settings · Periods & dates · Results, in the shared builder
// frame (saved state, Assign…, Next →). Everything saves as the teacher
// edits; assigning refreshes the page.

export function HandInBuilder({
  courseId,
  breadcrumb,
  handIn,
  periods,
  unassigned,
  canvasDue,
  students,
  activityId,
  semester,
  categories,
  categoryId: savedCategoryId,
  initialTab,
  notice,
  isNew,
  showTip,
  more,
  rowActions,
}: {
  courseId: string;
  breadcrumb: React.ReactNode;
  handIn: TeacherHandIn;
  periods: HandInPeriodRow[];
  /** The class's live periods it isn't assigned to yet. */
  unassigned: { id: string; label: string }[];
  /** When it was due in Canvas, if that's still to come. */
  canvasDue: string | null;
  students: HandInStudentRow[];
  activityId: string;
  semester: ItemSemester | null;
  /** The class's gradebook categories (none: it just counts), and the hand-in's. */
  categories: CategoryChoice[];
  categoryId: string | null;
  initialTab: HandInTab;
  isNew: boolean;
  showTip: boolean;
  /** Only the Test student has started it (OnlyTestStudent). */
  notice?: React.ReactNode;
  more: React.ReactNode;
  /** Archive / Restore for each assigned period (server-rendered buttons). */
  rowActions: Record<string, React.ReactNode>;
}) {
  const work = useOpenWork();
  const holds = handInHolds(work, handIn);
  const [rubric, setRubric] = useState<RubricRow[]>(holds.rubric.start);
  // A rubric's rows add up to the points.
  const [points, setPoints] = useState(holds.rubric.edit && holds.rubric.start.length ? rubricTotal(holds.rubric.start) : holds.points.start);
  const [sharpness, setSharpness] = useState<SharpnessChoice>(holds.sharpness.start);
  const [fileTypes, setFileTypes] = useState<FileType[]>(holds.fileTypes.start);
  const [categoryId, setCategoryId] = useState(savedCategoryId);
  const needsCategory = categories.length > 0 && categoryId === null;
  const category = { courseId, activityId, categories, value: categoryId, onSaved: setCategoryId };
  const assigned = periods.length;
  const live = periods.filter((p) => !p.archived);
  const handedIn = students.filter((s) => s.version !== null).length;
  const statuses: Record<HandInTab, TabStatus> = {
    instructions: instructionsHasContent(handIn.instructionsHtml) ? { tone: "done", text: "Written" } : { tone: "todo", text: "No instructions yet" },
    settings: needsCategory
      ? { tone: "todo", text: "Pick a grade category" }
      : { tone: "done", text: settingsSummary(points, rubric, sharpness, handIn.classSharpness, fileTypes) },
    periods: assigned === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: handInStatusTag(live.length) },
    results: assigned === 0 ? { tone: "todo", text: "Opens once assigned" } : { tone: "done", text: `${handedIn} of ${students.length} handed in` },
  };
  return (
    <BuilderShell
      notice={notice}
      kind="handin"
      breadcrumb={breadcrumb}
      title={handIn.title}
      saveTitle={(t) => saveHandIn(courseId, handIn.id, { title: t })}
      assigned={assigned}
      statusText={handInStatusTag(live.length)}
      archived={handIn.archived}
      preview={{ href: null, label: "", missing: "" }}
      tabs={[...HAND_IN_TABS]}
      labels={HAND_IN_TAB_LABELS}
      initialTab={initialTab}
      isNew={isNew}
      showTip={showTip}
      statuses={statuses}
      more={more}
      primary={null}
      panels={{
        instructions: <InstructionsPanel courseId={courseId} handIn={handIn} />,
        settings: (
          <SettingsPanel
            semesterRow={<SemesterRow courseId={courseId} activityId={activityId} semester={semester} disabled={handIn.archived} />}
            courseId={courseId}
            handIn={handIn}
            points={points}
            setPoints={setPoints}
            rubric={rubric}
            setRubric={setRubric}
            sharpness={sharpness}
            setSharpness={setSharpness}
            fileTypes={fileTypes}
            setFileTypes={setFileTypes}
            holds={holds}
            category={category}
          />
        ),
        periods: (
          <PeriodsPanel courseId={courseId} handIn={handIn} periods={periods} unassigned={unassigned} canvasDue={canvasDue} rowActions={rowActions} category={category} />
        ),
        results: <ResultsPanel courseId={courseId} activityId={activityId} handIn={handIn} periods={periods} students={students} />,
      }}
    />
  );
}

/** Its place in the gradebook, shared by Settings and the assign step. */
type Category = {
  courseId: string;
  activityId: string;
  categories: CategoryChoice[];
  value: string | null;
  onSaved: (categoryId: string) => void;
};

// ---------------------------------------------------------------------------
// Instructions

function InstructionsPanel({ courseId, handIn }: { courseId: string; handIn: TeacherHandIn }) {
  const uploads = useFileUploads(handIn.instructionsFiles);
  const hold = useHold(instructionsSpec(handIn.instructionsHtml));
  const [start] = useState(hold.start);
  const save = useAutosave((html: string) => saveHandIn(courseId, handIn.id, { instructions_html: html }), { delay: 1000, hold });
  return (
    <div className="max-w-3xl space-y-2" data-testid="hand-in-instructions-field">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold text-slate-900">Instructions for students</p>
        <SavedCheck state={save.state} error={save.error} />
      </div>
      <p className="text-xs text-slate-600">Students see this above the place to add their work. Say what to do and which pages to hand in.</p>
      {handIn.archived ? (
        <p className="text-sm text-slate-500">Instructions can&rsquo;t change while it&rsquo;s archived.</p>
      ) : (
        <FullEditor
          level="full"
          label="Instructions for students"
          value={start}
          onChange={(html) => save.schedule(html)}
          onBlur={() => save.saveNow()}
          placeholder="Do problems 1–6 on page 212. Show your work. Hand in a photo of each page."
          testId="hand-in-instructions"
          files={uploads}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings

function SettingsPanel({
  semesterRow,
  courseId,
  handIn,
  points,
  setPoints,
  rubric,
  setRubric,
  sharpness,
  setSharpness,
  fileTypes,
  setFileTypes,
  holds,
  category,
}: {
  semesterRow: React.ReactNode;
  courseId: string;
  handIn: TeacherHandIn;
  points: number;
  setPoints: (n: number) => void;
  rubric: RubricRow[];
  setRubric: (r: RubricRow[]) => void;
  sharpness: SharpnessChoice;
  setSharpness: (v: SharpnessChoice) => void;
  fileTypes: FileType[];
  setFileTypes: (v: FileType[]) => void;
  holds: ReturnType<typeof handInHolds>;
  category: Category;
}) {
  const pointsId = useId();
  const [pointsText_, setPointsText] = useState(String(points));
  const [pointsProblem, setPointsProblem] = useState<string | null>(null);
  const pointsSave = useAutosave((v: number) => saveHandIn(courseId, handIn.id, { points: v }), { hold: holds.points });
  const disabled = handIn.archived;
  const usesRubric = rubric.length > 0;
  const [release, setRelease] = useState<ResultsReleaseChoice>(holds.release.start);

  const commitPoints = () => {
    const n = Number(pointsText_.trim());
    if (!pointsText_.trim() || !Number.isFinite(n) || n <= 0 || n > 1000) {
      setPointsProblem("Use a number of points from 0.01 to 1000.");
      return;
    }
    const rounded = Math.round(n * 100) / 100;
    setPointsProblem(null);
    setPoints(rounded);
    if (rounded !== handIn.points || rounded !== points || holds.points.edit) pointsSave.saveNow(rounded);
  };

  return (
    <div className="divide-y divide-slate-100">
      <Row
        label="Points"
        htmlFor={pointsId}
        hint={usesRubric ? "The rubric's rows add up to this." : "You give one score out of this."}
        tag={points !== 10 ? <NotDefault /> : null}
        saved={<SavedCheck state={pointsSave.state} error={pointsSave.error} />}
      >
        {usesRubric ? (
          <p className="text-sm text-slate-800" data-testid="hand-in-points-total">
            {pointsText(points)}
          </p>
        ) : (
          <>
            <input
              id={pointsId}
              type="number"
              inputMode="decimal"
              min={0.01}
              max={1000}
              step="any"
              value={pointsText_}
              disabled={disabled}
              onChange={(e) => setPointsText(e.target.value)}
              onBlur={commitPoints}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitPoints();
              }}
              className={`${inputClass} mt-0 w-28`}
              data-testid="hand-in-points"
            />
            {pointsProblem && (
              <p role="alert" className="text-sm text-red-700">
                {pointsProblem}
              </p>
            )}
          </>
        )}
      </Row>
      {category.categories.length > 0 && <GradeCategoryRow {...category} disabled={disabled} />}
      {semesterRow}
      <RubricEditor
        courseId={courseId}
        handInId={handIn.id}
        rubric={rubric}
        hold={holds.rubric}
        disabled={disabled}
        onSaved={(rows, total) => {
          setRubric(rows);
          if (total !== undefined) {
            setPoints(total);
            setPointsText(String(total));
          }
        }}
      />
      <FileTypesField
        hint={`New hand-ins in this class start with: ${fileTypesText(handIn.classFileTypes)}.`}
        value={fileTypes}
        save={(v) => saveHandIn(courseId, handIn.id, { file_types: v })}
        hold={holds.fileTypes}
        onChange={setFileTypes}
        disabled={disabled}
        tag={sameFileTypes(fileTypes, handIn.classFileTypes) ? null : <NotDefault />}
        testId="hand-in-file-types"
      />
      {fileTypes.includes("photo") && (
      <ChoiceField<SharpnessChoice>
        legend="Photo check"
        hint={sharpness === "class" ? SHARPNESS_HINTS[handIn.classSharpness] : SHARPNESS_HINTS[sharpness]}
        value={sharpness}
        choices={[
          ["class", `Class setting (${SHARPNESS_LABELS[handIn.classSharpness]})`],
          ["normal", "Normal"],
          ["relaxed", "Relaxed"],
          ["off", "Off"],
        ]}
        save={(v) => saveHandIn(courseId, handIn.id, { photo_sharpness: v })}
        hold={holds.sharpness}
        onChange={setSharpness}
        disabled={disabled}
        tag={sharpness !== "class" ? <NotDefault /> : null}
        testId="hand-in-sharpness"
      />
      )}
      <ChoiceField<ResultsReleaseChoice>
        legend="When do students see scores?"
        hint={RELEASE_HINTS[release === "class" ? handIn.classRelease : release]}
        value={release}
        choices={[
          ["class", `Class setting (${RELEASE_LABELS[handIn.classRelease]})`],
          ["on_grade", RELEASE_LABELS.on_grade],
          ["after_close", RELEASE_LABELS.after_close],
          ["manual", RELEASE_LABELS.manual],
        ]}
        save={(v) => saveHandInResultsRelease(courseId, handIn.id, v)}
        hold={holds.release}
        onChange={setRelease}
        disabled={disabled}
        tag={release !== "class" ? <NotDefault /> : null}
        testId="hand-in-release"
      />
    </div>
  );
}

const rubricTotal = (rows: RubricRow[]) => Math.round(rows.reduce((sum, x) => sum + x.points, 0) * 100) / 100;

/** Each setting's part in Save changes. */
function handInHolds(work: ReturnType<typeof useOpenWork>, handIn: TeacherHandIn) {
  return {
    points: holdFor(work, settingSpec("points", "Points", handIn.points, String)),
    rubric: holdFor(
      work,
      settingSpec<RubricRow[]>("rubric", "Rubric", handIn.rubric, (rows) => rows.map((x) => `${x.title}, ${pointsText(x.points)}`).join("; ") || "No rubric"),
    ),
    sharpness: holdFor(
      work,
      settingSpec<SharpnessChoice>("photo_sharpness", "Photo check", handIn.sharpness, (v) => (v === "class" ? "Class setting" : SHARPNESS_LABELS[v])),
    ),
    fileTypes: holdFor(work, settingSpec<FileType[]>("file_types", "What students can hand in", handIn.fileTypes, fileTypesText)),
    release: holdFor(work, plainSpec<ResultsReleaseChoice>("release", "When students see scores", handIn.resultsRelease, (v) => (v === "class" ? "Class setting" : RELEASE_LABELS[v]))),
  };
}

const RELEASE_LABELS: Record<HandInRelease, string> = {
  on_grade: "As soon as you grade it",
  after_close: "After the last time to hand in",
  manual: "When you show them",
};
const RELEASE_HINTS: Record<HandInRelease, string> = {
  on_grade: "Each student sees their score, your note and your comments once you've given a score.",
  after_close: "Students see their scores once the last time to hand in has passed (else the due time).",
  manual: "Students see their scores when you press Show scores now on the Results tab.",
};

/** Optional rubric rows: a name and points each. With rows, the points are their total. */
function RubricEditor({
  courseId,
  handInId,
  rubric,
  hold,
  disabled,
  onSaved,
}: {
  courseId: string;
  handInId: string;
  rubric: RubricRow[];
  hold: Hold<RubricRow[]>;
  disabled: boolean;
  onSaved: (rows: RubricRow[], total?: number) => void;
}) {
  const [rows, setRows] = useState(rubric.map((r) => ({ title: r.title, points: String(r.points) })));
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAutosave(async (value: RubricRow[]) => {
    const r = await saveHandIn(courseId, handInId, { rubric: value });
    if (r.ok) onSaved(value, r.points);
    return r;
  }, {
    hold: {
      ...hold,
      put: (value) => {
        const held = hold.put(value);
        // The page shows it as it will be.
        if (held) onSaved(value, value.length ? rubricTotal(value) : undefined);
        return held;
      },
    },
  });
  const commit = (next: { title: string; points: string }[]) => {
    const clean: RubricRow[] = [];
    for (const r of next) {
      const n = Number(r.points);
      if (!r.title.trim()) return setProblem("Give each row a name.");
      if (!r.points.trim() || !Number.isFinite(n) || n <= 0 || n > 1000) return setProblem("Each row needs points from 0.01 to 1000.");
      clean.push({ title: r.title.trim(), points: Math.round(n * 100) / 100 });
    }
    setProblem(null);
    save.saveNow(clean);
  };
  return (
    <Row label="Rubric (optional)" hint="Rows you score one by one in the grader. No rows: one points box." tag={rows.length ? <NotDefault /> : null} saved={<SavedCheck state={save.state} error={save.error} />}>
      <div className="w-full space-y-2" data-testid="hand-in-rubric">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`rubric-${i}-title`}>
              Row {i + 1} name
            </label>
            <input
              id={`rubric-${i}-title`}
              value={r.title}
              disabled={disabled}
              maxLength={200}
              placeholder="Shows work"
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
              onBlur={() => commit(rows)}
              className={`${inputClass} mt-0 min-w-0 flex-1`}
              data-testid="rubric-title"
            />
            <label className="sr-only" htmlFor={`rubric-${i}-points`}>
              Row {i + 1} points
            </label>
            <input
              id={`rubric-${i}-points`}
              type="number"
              inputMode="decimal"
              min={0.01}
              step="any"
              value={r.points}
              disabled={disabled}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, points: e.target.value } : x)))}
              onBlur={() => commit(rows)}
              className={`${inputClass} mt-0 w-24`}
              data-testid="rubric-points"
            />
            <span className="text-sm text-slate-600">points</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const next = rows.filter((_, j) => j !== i);
                setRows(next);
                commit(next);
              }}
              className="rounded-md px-2 py-1 text-sm text-red-700 hover:bg-red-50"
              aria-label={`Remove row ${i + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        {problem && (
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
        )}
        {rows.length < 20 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setRows([...rows, { title: "", points: "" }])}
            className="text-sm font-medium text-brand-700 hover:underline"
            data-testid="rubric-add"
          >
            + Add a row
          </button>
        )}
      </div>
    </Row>
  );
}

// ---------------------------------------------------------------------------
// Periods & dates

function PeriodsPanel({
  courseId,
  handIn,
  periods,
  unassigned,
  canvasDue,
  rowActions,
  category,
}: {
  category: Category;
  courseId: string;
  handIn: TeacherHandIn;
  periods: HandInPeriodRow[];
  unassigned: { id: string; label: string }[];
  canvasDue: string | null;
  rowActions: Record<string, React.ReactNode>;
}) {
  return (
    <div className="space-y-6">
      {periods.length > 0 && (
        <section aria-labelledby="hand-in-assigned">
          <h2 id="hand-in-assigned" className="text-xl font-bold text-slate-900">
            Assigned
          </h2>
          <div className="mt-2 overflow-x-auto panel">
            <table className="site-table min-w-full text-sm">
              <thead>
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Period
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Opens
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Due
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Last time to hand in
                  </th>
                  <th scope="col" className="px-3 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <AssignedRow key={`${p.id}:${p.opensAt}:${p.dueAt}:${p.closesAt}`} courseId={courseId} row={p} disabled={handIn.archived} actions={rowActions[p.id]} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Work handed in after it&rsquo;s due is marked late. After the last time to hand in, students can&rsquo;t hand it in (leave it empty to allow any time).
          </p>
        </section>
      )}
      {!handIn.archived && unassigned.length > 0 && <AssignPlanner courseId={courseId} handInId={handIn.id} unassigned={unassigned} canvasDue={canvasDue} first={periods.length === 0} category={category} />}
      {!handIn.archived && unassigned.length === 0 && periods.length > 0 && <p className="text-sm text-slate-600">Assigned to every period of this class.</p>}
      {!handIn.archived && unassigned.length === 0 && periods.length === 0 && (
        <p className="text-sm text-slate-600">This class has no periods yet. Add one on the Students tab, then come back to assign the hand-in.</p>
      )}
      {handIn.archived && <p className="text-sm text-slate-600">This hand-in is archived. Unarchive it (More) to change its periods.</p>}
    </div>
  );
}

function datesProblem(d: { opensAt: string; dueAt: string | null; closesAt: string | null }): string | null {
  if (d.dueAt && Date.parse(d.dueAt) <= Date.parse(d.opensAt)) return "The due time has to be after it opens.";
  if (d.closesAt && Date.parse(d.closesAt) <= Date.parse(d.opensAt)) return "The last time to hand in has to be after it opens.";
  if (d.closesAt && d.dueAt && Date.parse(d.closesAt) < Date.parse(d.dueAt)) return "The last time to hand in can't be before it's due.";
  return null;
}

function AssignedRow({ courseId, row, disabled, actions }: { courseId: string; row: HandInPeriodRow; disabled: boolean; actions: React.ReactNode }) {
  const [noOpens, setNoOpens] = useState(false);
  const work = useWorkDates({ opensAt: row.opensAt, dueAt: row.dueAt, closesAt: row.closesAt }, (d) => saveHandInPeriod(courseId, row.id, d));
  const dates = work.dates;
  const change = (next: { opensAt: string | null; dueAt: string | null; closesAt: string | null }) => {
    setNoOpens(!next.opensAt);
    if (next.opensAt) work.change({ ...next, opensAt: next.opensAt });
  };
  const off = disabled || row.archived;
  return (
    <>
      <tr data-testid={`hand-in-period-${row.label}`}>
        <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap text-slate-900">
          {row.label}
          {row.archived && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-600">Archived</span>}
        </th>
        <td className="px-3 py-2">
          <DateTimeInput label={`Opens for ${row.label}`} value={dates.opensAt} disabled={off} onChange={(v) => change({ ...dates, opensAt: v })} />
        </td>
        <td className="px-3 py-2">
          <DateTimeInput
            label={`Due for ${row.label}`}
            value={dates.dueAt}
            disabled={off}
            placeholder="No due date"
            onChange={(v) => change({ ...dates, dueAt: v })}
            testId={`hand-in-due-${row.label}`}
          />
        </td>
        <td className="px-3 py-2">
          <DateTimeInput
            label={`Last time to hand in for ${row.label}`}
            value={dates.closesAt}
            disabled={off}
            placeholder="Any time"
            onChange={(v) => change({ ...dates, closesAt: v })}
            testId={`hand-in-closes-${row.label}`}
          />
          {noOpens ? (
            <p role="alert" className="mt-1 text-xs text-red-700">
              Choose when it opens.
            </p>
          ) : (
            <SavedCheck state={work.state === "failed" ? "idle" : work.state} />
          )}
        </td>
        <td className="px-3 py-2 text-right">{actions}</td>
      </tr>
      {!off && <ConfirmDatesRow columns={5} label={row.label} work={work} problem={noOpens ? "Choose when it opens." : datesProblem(dates)} onCancel={() => setNoOpens(false)} />}
    </>
  );
}

function AssignPlanner({
  courseId,
  handInId,
  unassigned,
  canvasDue,
  first,
  category,
}: {
  courseId: string;
  handInId: string;
  unassigned: { id: string; label: string }[];
  canvasDue: string | null;
  first: boolean;
  category: Category;
}) {
  const needsCategory = category.categories.length > 0 && category.value === null;
  // Asked for here when it had none; it stays so the pick can be seen and changed.
  const [askCategory] = useState(needsCategory);
  const router = useRouter();
  const assigned = useAssignedToast(courseId, "handin");
  const [now] = useState(() => Date.now());
  // Nothing ticked in advance: the teacher picks who gets it.
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(canvasDue);
  const [closesAt, setClosesAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const n = chosen.size;
  const rows = unassigned.filter((p) => chosen.has(p.id)).map((p) => ({ label: p.label, opensAt, dueAt }));
  const submit = () => {
    if (n === 0) return;
    const opens = opensAt ?? new Date().toISOString();
    const problem = datesProblem({ opensAt: opens, dueAt, closesAt });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    startTransition(async () => {
      const r = await assignHandIn(
        courseId,
        handInId,
        [...chosen].map((periodId) => ({ periodId, opensAt: opens, dueAt, closesAt })),
      );
      if (r.error) setError(r.error);
      if (r.assigned) {
        assigned(r.message ?? `Assigned to ${r.assigned} ${r.assigned === 1 ? "period" : "periods"}`, r.assignedIds ?? []);
        router.refresh();
      }
    });
  };
  return (
    <section aria-labelledby="hand-in-assign" className="space-y-4 panel p-5" data-testid="hand-in-assign">
      <h2 id="hand-in-assign" className="panel-title">
        {first ? "Assign to periods" : "Assign to more periods"}
      </h2>
      <fieldset>
        <legend className="text-sm text-slate-700">Periods</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {unassigned.map((p) => (
            <label key={p.id} className="flex items-center gap-2 rounded-full border border-slate-300 px-3 py-1 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={chosen.has(p.id)}
                onChange={(e) =>
                  setChosen((c) => {
                    const next = new Set(c);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    return next;
                  })
                }
                className="size-4"
              />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-6">
        <div>
          <p className="text-sm text-slate-700">Opens</p>
          <DateTimeInput label="Opens" value={opensAt} onChange={setOpensAt} placeholder="Now" testId="hand-in-assign-opens" />
        </div>
        <div>
          <p className="text-sm text-slate-700">Due (optional)</p>
          <DateTimeInput label="Due" value={dueAt} onChange={setDueAt} placeholder="No due date" testId="hand-in-assign-due" />
        </div>
        <div>
          <p className="text-sm text-slate-700">Last time to hand in (optional)</p>
          <DateTimeInput label="Last time to hand in" value={closesAt} onChange={setClosesAt} placeholder="Any time" testId="hand-in-assign-closes" />
        </div>
      </div>
      {canvasDue && dueAt === canvasDue && <CanvasDueNote dueAt={canvasDue} />}
      {askCategory && <GradeCategoryRow {...category} />}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <MissingDue rows={rows} now={now} />
      {needsCategory ? (
        <button type="button" className={primaryButtonClass} disabled data-testid="hand-in-assign-submit">
          {PICK_CATEGORY}
        </button>
      ) : (
        <AssignButton
          rows={rows}
          now={now}
          blocked={n === 0 ? "Choose at least one period." : null}
          busy={pending}
          onAssign={submit}
          where={{ courseId, kind: "handin", itemId: handInId }}
          testId="hand-in-assign-submit"
        />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Results (until the grader: who handed in, and their PDF)

/** "Download all (zip)": each student's newest version in a period, with comments, in one zip. */
function DownloadAll({ handIn, period, many }: { handIn: TeacherHandIn; period: HandInPeriodRow; many: boolean }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "note"; text: string } | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={progress !== null}
        onClick={() => {
          setMessage(null);
          setProgress({ done: 0, total: 0 });
          periodZipDataAction(period.id)
            .then((rows) => {
              if (!rows) throw new Error("load");
              return periodZip(rows, { title: handIn.title, points: handIn.points, rubric: handIn.rubric }, (done, total) => setProgress({ done, total }));
            })
            .then(
            (r) => {
              setProgress(null);
              if (r.files === 0) {
                setMessage({ kind: "note", text: r.skipped.length ? "The PDFs are still being made. Try again in a minute." : "Nobody has handed in yet." });
                return;
              }
              saveFile(r.bytes, `${safeFileName(`${handIn.title}${many ? ` - ${period.label}` : ""}`)}.zip`, "application/zip");
              if (r.skipped.length)
                setMessage({ kind: "note", text: `Left out (PDF still being made): ${r.skipped.join(", ")}. Download again in a minute to include them.` });
            },
            () => {
              setProgress(null);
              setMessage({ kind: "error", text: DOWNLOAD_FAILED });
            },
          );
        }}
        data-testid="hand-in-download-all"
      >
        {progress
          ? progress.total
            ? `Preparing ${progress.done} of ${progress.total}…`
            : "Preparing…"
          : `Download all${many ? ` ${period.label}` : ""} (zip)`}
      </button>
      {message && (
        <span role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-700" : "text-slate-700"}`} data-testid="hand-in-download-message">
          {message.text}
        </span>
      )}
    </span>
  );
}

const STATUS_TEXT: Record<HandInStudentRow["status"], string> = {
  handed_in: "Handed in",
  late: "Handed in late",
  missing: "Missing",
  not_yet: "Not handed in",
  excused: "Excused",
};

function ResultsPanel({
  courseId,
  activityId,
  handIn,
  periods,
  students,
}: {
  courseId: string;
  activityId: string;
  handIn: TeacherHandIn;
  periods: HandInPeriodRow[];
  students: HandInStudentRow[];
}) {
  const [period, setPeriod] = useState<string>("all");
  const labelFor = new Map(periods.map((p) => [p.periodId, p.label]));
  if (periods.length === 0) return <p className="text-sm text-slate-600">Assign it to a period first. Students&rsquo; hand-ins show here.</p>;
  if (students.length === 0) return <p className="text-sm text-slate-600">No students yet, or it hasn&rsquo;t opened. Students&rsquo; hand-ins show here once it opens.</p>;
  const shown = period === "all" ? students : students.filter((s) => s.periodId === period);
  // Excused students are out of the counts.
  const counted = shown.filter((s) => s.status !== "excused");
  const handedIn = counted.filter((s) => s.version !== null).length;
  const toGrade = counted.filter((s) => s.version !== null && (s.score === null || s.toGrade)).length;
  const manual = (handIn.resultsRelease === "class" ? handIn.classRelease : handIn.resultsRelease) === "manual";
  const gradable = periods.filter((p) => (period === "all" || p.periodId === period) && students.some((s) => s.periodId === p.periodId && s.version !== null));
  return (
    <div className="space-y-3" data-testid="hand-in-results">
      <div className="flex flex-wrap items-center gap-3">
        {periods.length > 1 && (
          <label className="text-sm text-slate-700">
            Period{" "}
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={`${inputClass} mt-0 inline-block w-auto`}>
              <option value="all">All periods</option>
              {periods.map((p) => (
                <option key={p.periodId} value={p.periodId}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="text-sm text-slate-700" role="status" data-testid="hand-in-results-count">
          {handedIn} of {counted.length} handed in · {toGrade === 0 ? "all graded" : `${toGrade} to grade`}
        </p>
      </div>
      {gradable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {gradable.map((p) => (
            <a key={p.periodId} href={graderPath(courseId, handIn.id, p.periodId)} className={primaryButtonClass} data-testid="hand-in-grade">
              Grade{periods.length > 1 ? ` ${p.label}` : ""}
            </a>
          ))}
          {gradable.map((p) => (
            <DownloadAll key={`z-${p.periodId}`} handIn={handIn} period={p} many={periods.length > 1} />
          ))}
          {gradable
            .filter((p) => manual || p.resultsHidden)
            .map((p) =>
              p.resultsReleasedAt ? (
                <span key={`r-${p.periodId}`} className="text-sm text-emerald-700" data-testid="hand-in-released">
                  ✓ Scores shown{periods.length > 1 ? ` in ${p.label}` : ""} since <LocalTime value={p.resultsReleasedAt} />
                </span>
              ) : (
                <ShowScores key={`r-${p.periodId}`} courseId={courseId} period={p} many={periods.length > 1} />
              ),
            )}
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="site-table min-w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-3 py-2">
                Student
              </th>
              {periods.length > 1 && (
                <th scope="col" className="px-3 py-2">
                  Period
                </th>
              )}
              <th scope="col" className="px-3 py-2">
                Status
              </th>
              <th scope="col" className="px-3 py-2">
                Handed in
              </th>
              <th scope="col" className="px-3 py-2">
                Pages
              </th>
              <th scope="col" className="px-3 py-2">
                Version
              </th>
              <th scope="col" className="px-3 py-2">
                Due
              </th>
              <th scope="col" className="px-3 py-2">
                Score
              </th>
              <th scope="col" className="px-3 py-2">
                Work
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => (
              <tr key={`${s.assignmentId}:${s.studentId}`} data-testid="hand-in-result-row" data-status={s.status}>
                <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap text-slate-900">
                  {s.name}
                </th>
                {periods.length > 1 && <td className="px-3 py-2 whitespace-nowrap">{labelFor.get(s.periodId)}</td>}
                <td className={`px-3 py-2 whitespace-nowrap ${s.status === "missing" ? "font-medium text-red-700" : s.status === "late" ? "text-amber-800" : ""}`}>
                  {STATUS_TEXT[s.status]}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{s.handedInAt ? <LocalTime value={s.handedInAt} /> : "—"}</td>
                <td className="px-3 py-2">{s.pageCount ?? "—"}</td>
                <td className="px-3 py-2">{s.version ?? "—"}</td>
                <td className="px-3 py-2">
                  <StudentDue courseId={courseId} row={s} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums" data-testid="hand-in-score">
                  {s.version === null || (s.status === "excused" && s.score === null) ? (
                    "—"
                  ) : s.score === null ? (
                    <span className="text-slate-600">To grade</span>
                  ) : (
                    <>
                      {s.status === "excused" && "Scored "}
                      {num(s.score)} / {num(handIn.points)}
                      {s.toGrade && s.status !== "excused" && <span className="block text-xs text-brand-700">New version to grade</span>}
                    </>
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="flex flex-wrap items-center gap-3">
                    {s.version !== null && (
                      <a href={graderPath(courseId, handIn.id, s.periodId, s.studentId)} className="font-medium text-brand-700 hover:underline" data-testid="hand-in-grade-row">
                        Grade
                      </a>
                    )}
                    <WorkLink row={s} />
                    <ExcuseButton courseId={courseId} activityId={activityId} studentId={s.studentId} name={s.name} title={handIn.title} excused={s.status === "excused"} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Show scores now" for a period (when students see scores only once shown). */
function ShowScores({ courseId, period, many }: { courseId: string; period: HandInPeriodRow; many: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={pending} aria-busy={pending}
        onClick={async () => {
          if (!(await askConfirm({ message: `Show scores${many ? ` in ${period.label}` : ""} now? Students see their score, your note and your comments on graded work, and on work you grade from now on.`, action: "Show scores" }))) return;
          start(async () => {
            const r = await releaseHandInResults(courseId, period.id);
            setError(r?.error ?? null);
            if (!r?.error) router.refresh();
          });
        }}
        data-testid="hand-in-show-scores"
      >
        {pending ? "Showing…" : `Show scores now${many ? ` (${period.label})` : ""}`}
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}

function WorkLink({ row }: { row: HandInStudentRow }) {
  if (row.pdfUrl) {
    return (
      <a href={row.pdfUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline" data-testid="hand-in-pdf-link">
        Open PDF
      </a>
    );
  }
  if (row.pageUrls.length) {
    return (
      <span className="flex flex-wrap gap-2" data-testid="hand-in-photo-links">
        <span className="text-slate-500">PDF being made ·</span>
        {row.pageUrls.map((u, i) => (
          <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
            Page {i + 1}
          </a>
        ))}
      </span>
    );
  }
  return <span className="text-slate-400">—</span>;
}

/** The student's due time, and a later one just for them. */
function StudentDue({ courseId, row }: { courseId: string; row: HandInStudentRow }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<string | null>(row.ownDueAt ?? row.effectiveDueAt);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = (due: string | null) =>
    startTransition(async () => {
      setError(null);
      const r = await setHandInStudentDue(courseId, row.assignmentId, row.studentId, due);
      if (r.error) setError(r.error);
      else {
        toast({ message: r.message ?? "Saved" });
        setEditing(false);
        router.refresh();
      }
    });
  if (!editing) {
    return (
      <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
        {row.effectiveDueAt ? <LocalTime value={row.effectiveDueAt} /> : "No due date"}
        {row.ownDueAt && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800">their own</span>}
        {row.effectiveDueAt && (
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-medium text-brand-700 hover:underline" aria-label={`Change ${row.name}'s due time`}>
            Change
          </button>
        )}
      </span>
    );
  }
  return (
    <div className="space-y-1">
      <DateTimeInput label={`Due for ${row.name}`} value={value} onChange={setValue} placeholder="Period's due time" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryButtonClass} disabled={pending || !value} aria-busy={pending} onClick={() => save(value)}>
          {pending ? "Saving…" : "Save"}
        </button>
        {row.ownDueAt && (
          <button type="button" className={secondaryButtonClass} disabled={pending} aria-busy={pending} onClick={() => save(null)}>
            Use the period&rsquo;s
          </button>
        )}
        <button type="button" className="text-sm text-slate-600 hover:underline" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
