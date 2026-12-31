"use client";

import { gradingNowText, whoText, type Together } from "@/lib/grading-together";
import { useGradingNow } from "@/app/ui/grading-now";
import { useClassRole } from "@/app/ui/class-role";
import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { AssignButton, MissingDue, useAssignedToast } from "@/app/ui/assign-button";
import { askConfirm } from "@/app/ui/confirm";
import { GradeCategoryRow, PICK_CATEGORY, SemesterRow, type CategoryChoice } from "@/app/ui/item-grading";
import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { useCarefulSave } from "@/app/ui/careful-save";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { AssignedWho, NeverSeeIt, useWhoPlan, WhoTable } from "@/app/ui/who";
import { ChoiceField, instructionsSpec, NotDefault, Row } from "@/app/ui/assessment-settings";
import { BuilderShell } from "@/app/ui/builder-shell";
import { WhoHandsIn } from "@/app/ui/hand-in/who-hands-in";
import { SubmitByField } from "@/app/ui/hand-in/submit-by-field";
import { FileTypesField } from "@/app/ui/hand-in/file-types-field";
import { holdFor, plainSpec, settingSpec, useHold, useOpenWork, useSettled } from "@/app/ui/open-work";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ClassRubricResults } from "@/app/ui/rubric/class-results";
import { RubricOnHandIn, rubricSpec } from "@/app/ui/rubric/on-hand-in";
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
import { rubricTotal, type RubricUse } from "@/lib/rubric";
import { checkInPath, classGradesPath, graderPath } from "@/lib/paths";
import { SUBMIT_LABELS, takesFiles, takesPaper, type SubmitChoice } from "@/lib/submit-by";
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
  together,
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
  together: Together | null;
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
  useSettled(Object.values(holds));
  const [rubric, setRubric] = useState<RubricUse | null>(holds.rubric.start);
  // A rubric that sets the score sets the points too.
  const [points, setPoints] = useState(holds.rubric.edit && holds.rubric.start?.sets_score ? rubricTotal(holds.rubric.start.rubric) : holds.points.start);
  const [sharpness, setSharpness] = useState<SharpnessChoice>(holds.sharpness.start);
  const [fileTypes, setFileTypes] = useState<FileType[]>(holds.fileTypes.start);
  const [submitBy, setSubmitBy] = useState<SubmitChoice>(holds.submitBy.start);
  const [categoryId, setCategoryId] = useState(savedCategoryId);
  const needsCategory = categories.length > 0 && categoryId === null;
  const category = { courseId, activityId, categories, value: categoryId, onSaved: setCategoryId };
  const assigned = periods.length;
  const live = periods.filter((p) => !p.archived);
  const online = students.filter((s) => s.version !== null).length;
  const handedIn = students.filter(isIn).length;
  const statuses: Record<HandInTab, TabStatus> = {
    instructions: instructionsHasContent(handIn.instructionsHtml) ? { tone: "done", text: "Written" } : { tone: "todo", text: "No instructions yet" },
    settings: needsCategory
      ? { tone: "todo", text: "Pick a grade category" }
      : { tone: "done", text: settingsSummary(points, rubric?.rubric.rows.length ?? 0, sharpness, handIn.classSharpness, fileTypes, submitBy) },
    periods: assigned === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: handInStatusTag(live.length) },
    results: assigned === 0 ? { tone: "todo", text: "Opens once assigned" } : { tone: "done", text: handIn.submitBy === "class" ? `${students.filter((s) => s.score !== null).length} of ${students.length} scored` : `${handedIn} of ${students.length} ${handIn.submitBy === "paper" ? "checked in" : "handed in"}` },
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
            submitBy={submitBy}
            setSubmitBy={setSubmitBy}
            holds={holds}
            category={category}
            graded={students.filter((s) => s.graded && s.version !== null).length}
            handedIn={online}
          />
        ),
        periods: (
          <PeriodsPanel courseId={courseId} handIn={handIn} periods={periods} unassigned={unassigned} canvasDue={canvasDue} rowActions={rowActions} category={category} />
        ),
        results: <ResultsPanel courseId={courseId} activityId={activityId} handIn={handIn} periods={periods} students={students} together={together} />,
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
  const save = useAutosave(useCarefulSave("handin", courseId, handIn.id, handIn.instructionsHtml), { delay: 1000, hold });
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
  submitBy,
  setSubmitBy,
  holds,
  category,
  graded,
  handedIn,
}: {
  /** Students with a score, and with anything handed in. */
  graded: number;
  handedIn: number;
  semesterRow: React.ReactNode;
  courseId: string;
  handIn: TeacherHandIn;
  points: number;
  setPoints: (n: number) => void;
  rubric: RubricUse | null;
  setRubric: (r: RubricUse | null) => void;
  sharpness: SharpnessChoice;
  setSharpness: (v: SharpnessChoice) => void;
  fileTypes: FileType[];
  setFileTypes: (v: FileType[]) => void;
  submitBy: SubmitChoice;
  setSubmitBy: (v: SubmitChoice) => void;
  holds: ReturnType<typeof handInHolds>;
  category: Category;
}) {
  const pointsId = useId();
  const [pointsText_, setPointsText] = useState(String(points));
  const [pointsProblem, setPointsProblem] = useState<string | null>(null);
  const pointsSave = useAutosave((v: number) => saveHandIn(courseId, handIn.id, { points: v }), { hold: holds.points });
  const disabled = handIn.archived;
  const usesRubric = rubric?.sets_score === true;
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
      <SubmitByField courseId={courseId} handIn={handIn} value={submitBy} onChange={setSubmitBy} hold={holds.submitBy} noteHold={holds.submitNote} handedIn={handedIn} disabled={disabled} />
      <Row
        label="Points"
        htmlFor={pointsId}
        hint={usesRubric ? undefined : "You give one score out of this."}
        tag={points !== 10 ? <NotDefault /> : null}
        saved={<SavedCheck state={pointsSave.state} error={pointsSave.error} />}
      >
        {usesRubric ? (
          <p className="text-sm text-slate-800" data-testid="hand-in-points-total">
            <span className="font-semibold">{pointsText(points)}</span> from the rubric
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
      <WhoHandsIn courseId={courseId} handIn={handIn} hold={holds.groups} handedIn={handedIn} disabled={disabled} />
      {category.categories.length > 0 && <GradeCategoryRow {...category} disabled={disabled} />}
      {semesterRow}
      <RubricOnHandIn
        courseId={courseId}
        handInId={handIn.id}
        points={points}
        use={rubric}
        hold={holds.rubric}
        graded={graded}
        handedIn={handedIn}
        disabled={disabled}
        onChange={(use, total) => {
          setRubric(use);
          if (total !== undefined) {
            setPoints(total);
            setPointsText(String(total));
          }
        }}
      />
      {takesFiles(submitBy) && <FileTypesField
        hint={`New hand-ins in this class start with: ${fileTypesText(handIn.classFileTypes)}.`}
        value={fileTypes}
        save={(v) => saveHandIn(courseId, handIn.id, { file_types: v })}
        hold={holds.fileTypes}
        onChange={setFileTypes}
        disabled={disabled}
        tag={sameFileTypes(fileTypes, handIn.classFileTypes) ? null : <NotDefault />}
        testId="hand-in-file-types"
      />}
      {takesFiles(submitBy) && fileTypes.includes("photo") && (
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

/** Each setting's part in Save changes. */
function handInHolds(work: ReturnType<typeof useOpenWork>, handIn: TeacherHandIn) {
  return {
    points: holdFor(work, settingSpec("points", "Points", handIn.points, String)),
    rubric: holdFor(work, rubricSpec(handIn.rubric)),
    sharpness: holdFor(
      work,
      settingSpec<SharpnessChoice>("photo_sharpness", "Photo check", handIn.sharpness, (v) => (v === "class" ? "Class setting" : SHARPNESS_LABELS[v])),
    ),
    fileTypes: holdFor(work, settingSpec<FileType[]>("file_types", "What students can hand in", handIn.fileTypes, fileTypesText)),
    submitBy: holdFor(work, settingSpec<SubmitChoice>("submit_by", "How students submit it", handIn.submitBy, (v) => SUBMIT_LABELS[v])),
    submitNote: holdFor(work, settingSpec<string>("submit_note", "Where they put it", handIn.submitNote, (v) => v || "Not said")),
    groups: holdFor(
      work,
      settingSpec<string | null>("group_set_id", "Who hands it in", handIn.groupSetId, (v) => (v === null ? "Each student" : `One for each group (${handIn.groupSets.find((s) => s.id === v)?.name ?? "groups"})`)),
    ),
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
  const work = useWorkDates({ opensAt: row.opensAt, dueAt: row.dueAt, closesAt: row.closesAt }, (d, was) => saveHandInPeriod(courseId, row.id, d, was));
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
      <tr className="row-more">
        <td colSpan={5} className="px-3 pb-3">
          <AssignedWho courseId={courseId} assignmentId={row.id} periodId={row.periodId} label={row.label} usual={row} disabled={off} />
        </td>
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
  const assigned = useAssignedToast(courseId, "handin");
  const [now] = useState(() => Date.now());
  // Nothing ticked in advance: the teacher picks who gets it.
  const who = useWhoPlan("handin");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(unassigned.flatMap((p) => (p.id === who.start ? [p.id] : []))));
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(canvasDue);
  const [closesAt, setClosesAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const n = chosen.size;
  const picked = unassigned.filter((p) => chosen.has(p.id));
  const rows = unassigned.filter((p) => chosen.has(p.id)).map((p) => ({ label: p.label, opensAt, dueAt }));
  const submit = () => {
    if (n === 0) return;
    const opens = opensAt ?? new Date().toISOString();
    const problem = datesProblem({ opensAt: opens, dueAt, closesAt });
    if (problem) {
      setError(problem);
      return;
    }
    setDone(false);
    setError(null);
    startTransition(async () => {
      const r = await assignHandIn(
        courseId,
        handInId,
        [...chosen].map((periodId) => ({ periodId, opensAt: opens, dueAt, closesAt, ...who.payload(periodId, { opensAt: opens, dueAt }) })),
      );
      if (r.error) setError(r.error);
      if (r.assigned) {
        setDone(true);
        assigned(r.message ?? `Assigned to ${r.assigned} ${r.assigned === 1 ? "period" : "periods"}`, r.assignedIds ?? []);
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
      <WhoTable plan={who} periods={picked} />
      {picked.length > 0 && <NeverSeeIt plan={who} />}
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
          blocked={n === 0 ? "Choose at least one period." : (picked.map((p) => who.problem(p.id, { opensAt, dueAt }, now)).find(Boolean) ?? null)}
          students={who.count(picked.map((p) => p.id))}
          busy={pending}
          done={done}
          onAssign={submit}
          where={{ courseId, kind: "handin", itemId: handInId }}
          testId="hand-in-assign-submit"
        />
      )}
      {who.popUp}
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
              return periodZip(rows, { title: handIn.title, points: handIn.points, rubric: handIn.rubric?.rubric ?? null }, (done, total) => setProgress({ done, total }));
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

/** Something came in: handed in online, or the paper is checked in. */
const isIn = (s: HandInStudentRow) => s.version !== null || s.paper === "in";
const statusWords = (s: HandInStudentRow, by: SubmitChoice) =>
  s.version === null && by === "class" && s.status !== "excused" ? "Done in class" : s.version === null && s.paper === "in" ? "Checked in" : s.status === "not_yet" && by === "paper" ? "Not checked in" : STATUS_TEXT[s.status];

export function ResultsPanel({
  courseId,
  activityId,
  handIn,
  periods,
  students,
  together,
}: {
  courseId: string;
  activityId: string;
  handIn: TeacherHandIn;
  periods: HandInPeriodRow[];
  students: HandInStudentRow[];
  together: Together | null;
}) {
  const { canEdit } = useClassRole();
  const open = useGradingNow(activityId, null, together !== null);
  const [period, setPeriod] = useState<string>("all");
  const labelFor = new Map(periods.map((p) => [p.periodId, p.label]));
  if (periods.length === 0) return <p className="text-sm text-slate-600">Assign it to a period first. Students&rsquo; hand-ins show here.</p>;
  if (students.length === 0) return <p className="text-sm text-slate-600">No students yet, or it hasn&rsquo;t opened. Students&rsquo; hand-ins show here once it opens.</p>;
  const shown = period === "all" ? students : students.filter((s) => s.periodId === period);
  // Excused students are out of the counts.
  const counted = shown.filter((s) => s.status !== "excused");
  const handedIn = counted.filter(isIn).length;
  const toGrade = counted.filter((s) => isIn(s) && (!s.graded || s.toGrade)).length;
  const papers = takesPaper(handIn.submitBy);
  const inClass = handIn.submitBy === "class";
  const scored = counted.filter((s) => s.score !== null).length;
  const anyIn = inClass ? scored > 0 || toGrade > 0 : handedIn > 0;
  const manual = (handIn.resultsRelease === "class" ? handIn.classRelease : handIn.resultsRelease) === "manual";
  const gradable = periods.filter((p) => (period === "all" || p.periodId === period) && students.some((s) => s.periodId === p.periodId && s.version !== null));
  // Scores typed for papers wait to be shown as graded files do.
  const sharing = periods.filter((p) => gradable.includes(p) || ((period === "all" || p.periodId === period) && handIn.submitBy !== "online" && students.some((s) => s.periodId === p.periodId && s.score !== null)));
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
          {inClass && !anyIn ? "Done in class, so there’s nothing to hand in." : inClass ? `${scored} of ${counted.length} scored` : `${handedIn} of ${counted.length} ${handIn.submitBy === "paper" ? "checked in" : "handed in"}`}
          {!anyIn || (inClass && toGrade === 0) ? "" : " · "}
          {!anyIn || (inClass && toGrade === 0) ? "" : toGrade === 0 ? "all graded" : `${toGrade} to grade`}
        </p>
      </div>
      {(papers || inClass) && (
        <div className="flex flex-wrap items-center gap-2">
          {papers && (
            <a href={checkInPath(courseId, handIn.id, period === "all" ? undefined : periods.find((p) => p.periodId === period)?.id)} className={primaryButtonClass} data-testid="check-in-papers">
              Check in papers
            </a>
          )}
          <a href={classGradesPath(courseId, { period: period === "all" ? null : period })} className={secondaryButtonClass} data-testid="type-scores">
            Type scores in Grades
          </a>
        </div>
      )}
      {sharing.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {gradable.map((p) => (
            <a key={p.periodId} href={graderPath(courseId, handIn.id, p.periodId)} className={primaryButtonClass} data-testid="hand-in-grade">
              Grade{periods.length > 1 ? ` ${p.label}` : ""}
            </a>
          ))}
          {gradable.map((p) => (
            <DownloadAll key={`z-${p.periodId}`} handIn={handIn} period={p} many={periods.length > 1} />
          ))}
          {canEdit && sharing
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
      {handIn.rubric && (
        <ClassRubricResults
          rubric={handIn.rubric.rubric}
          students={counted}
          handedIn={handedIn}
          gradeHref={(id) => graderPath(courseId, handIn.id, counted.find((s) => s.studentId === id)!.periodId, id)}
        />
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
                  {s.group && <span className="block text-xs font-normal text-slate-600">{s.group}</span>}
                </th>
                {periods.length > 1 && <td className="px-3 py-2 whitespace-nowrap">{labelFor.get(s.periodId)}</td>}
                <td className={`px-3 py-2 whitespace-nowrap ${s.status === "missing" ? "font-medium text-red-700" : s.status === "late" ? "text-amber-800" : ""}`}>
                  {statusWords(s, handIn.submitBy)}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{s.handedInAt ? <LocalTime value={s.handedInAt} /> : "—"}</td>
                <td className="px-3 py-2">{s.pageCount ?? "—"}</td>
                <td className="px-3 py-2">{s.version ?? "—"}</td>
                <td className="px-3 py-2">
                  <StudentDue courseId={courseId} row={s} />
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums" data-testid="hand-in-score">
                  {(!isIn(s) && s.score === null) || (s.status === "excused" && s.score === null) ? (
                    "—"
                  ) : s.score === null ? (
                    <span className="text-slate-600">{s.graded ? "Feedback given" : "To grade"}</span>
                  ) : (
                    <>
                      {s.status === "excused" && "Scored "}
                      {num(s.score)} / {num(s.outOf)}
                      {whoText(together, s.scoredBy) && <span data-testid="scored-by"> · {whoText(together, s.scoredBy)}</span>}
                      {s.rows && s.rows.gave !== null && <span className="block text-xs text-slate-600">Rubric gave {num(s.rows.gave)}</span>}
                      {s.toGrade && s.status !== "excused" && <span className="block text-xs text-brand-700">New version to grade</span>}
                    </>
                  )}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {s.studentId in open && (
                    <span className="mb-1 block w-fit rounded-md bg-late px-2 py-0.5 font-semibold text-lateink" data-testid="grading-now">
                      {gradingNowText(open[s.studentId])}
                    </span>
                  )}
                  <span className="flex flex-wrap items-center gap-3">
                    {s.version !== null && (
                      <a href={graderPath(courseId, handIn.id, s.periodId, s.studentId)} className="font-medium text-brand-700 hover:underline" data-testid="hand-in-grade-row">
                        {s.studentId in open ? "Open anyway" : "Grade"}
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
      {together && <p className="text-sm text-slate-700">Next student skips anyone another teacher has open, so two people don&rsquo;t grade the same work by accident.</p>}
    </div>
  );
}

/** "Show scores now" for a period (when students see scores only once shown). */
function ShowScores({ courseId, period, many }: { courseId: string; period: HandInPeriodRow; many: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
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
  const { canEdit } = useClassRole();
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
      }
    });
  if (!editing) {
    return (
      <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
        {row.effectiveDueAt ? <LocalTime value={row.effectiveDueAt} /> : "No due date"}
        {row.ownDueAt && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800">their own</span>}
        {canEdit && row.effectiveDueAt && (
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
