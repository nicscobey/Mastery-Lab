"use client";

import { CanvasDueNote } from "@/app/ui/canvas-due-note";
import { AssignButton, MissingDue, useAssignedToast } from "@/app/ui/assign-button";
import { GradeCategoryRow, PICK_CATEGORY, SemesterRow, type CategoryChoice } from "@/app/ui/item-grading";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { AssignedWho, NeverSeeIt, useWhoPlan, WhoTable } from "@/app/ui/who";
import { categorySpec, ChoiceField, labelOf, NotDefault, Row, SwitchField } from "@/app/ui/assessment-settings";
import { BuilderShell } from "@/app/ui/builder-shell";
import { holdFor, onOff, settingSpec, useHold, useOpenWork, useSettled, type FieldSpec } from "@/app/ui/open-work";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ConfirmDatesRow, useWorkDates } from "@/app/ui/confirm-dates";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import type { ItemSemester } from "@/lib/semester-data";
import { PickFromBank, QuestionEditor, QuestionList, QuestionTimeline } from "@/app/ui/video/video-questions";
import { LinkProblem, PendingChanges, ReplaceVideo, VideoNeeded } from "@/app/ui/video/video-attention";
import { ResultsPanel } from "@/app/ui/video/video-results";
import { VideoPlayer, type PlayerHandle } from "@/app/ui/video/video-player";
import type { TabStatus } from "@/lib/assessment-page";
import { pointsText } from "@/lib/canvas-course/report";
import { changeLine } from "@/lib/open-work";
import { assignVideo, saveVideoLength, saveVideoPeriod, saveVideoSettings } from "@/lib/video-actions";
import type { TeacherVideo, VideoPeriodRow, VideoSkill, VideoStudentRow } from "@/lib/video-data";
import type { VideoAnswer } from "@/lib/video-results";
import { setVideoCategory } from "@/lib/video-question-actions";
import {
  CREDIT_LABELS,
  gradedText,
  TRIES_CHOICES,
  triesFromValue,
  triesValue,
  type LaterTryCredit,
  type TeacherQuestion,
} from "@/lib/video-questions";
import {
  formatTime,
  parseTime,
  playRange,
  SOURCE_LABELS,
  SPEEDS,
  trimProblem,
  VIDEO_TAB_LABELS,
  VIDEO_TABS,
  videoSettingsNotDefault,
  videoSettingsSummary,
  videoStatusTag,
  type SkipMode,
  type VideoTab,
} from "@/lib/videos";

// A video's page (docs/unit-videos-design.md, "Teacher: one page, four
// tabs"): Video & questions · Settings · Periods & dates · Results, in the
// shared builder frame (saved state, Assign…, Next →). Everything saves as
// the teacher edits; assigning and replacing the link refresh the page.

export function VideoBuilder({
  courseId,
  breadcrumb,
  video,
  periods,
  unassigned,
  students,
  initialTab,
  notice,
  isNew,
  showTip,
  more,
  rowActions,
  activityId,
  semester,
  questions,
  skills,
  categories,
  defaultCategoryId,
  answers,
  watchCounts,
  pending,
  now,
  teacherEmail,
  teacherId,
  canvasDue,
  notGiven,
}: {
  courseId: string;
  breadcrumb: React.ReactNode;
  video: TeacherVideo;
  activityId: string;
  semester: ItemSemester | null;
  questions: TeacherQuestion[];
  skills: VideoSkill[];
  categories: { id: string; name: string }[];
  defaultCategoryId: string | null;
  answers: VideoAnswer[];
  watchCounts: number[][];
  /** Changes waiting to be applied, and whose scores they'd change. */
  pending: { waiting: number; students: number };
  /** The server's time, for "due within 2 days". */
  now: number;
  /** The teacher's own sign-in email, so "Message N" opens Gmail in that account. */
  teacherEmail: string | null;
  /** The teacher's own folder for new question pictures. */
  teacherId: string;
  /** When it was due in Canvas, if that's still to come. */
  canvasDue: string | null;
  periods: VideoPeriodRow[];
  /** The class's live periods it isn't assigned to yet. */
  unassigned: { id: string; label: string }[];
  students: VideoStudentRow[];
  initialTab: VideoTab;
  isNew: boolean;
  showTip: boolean;
  /** Only the Test student has started it (OnlyTestStudent). */
  notice?: React.ReactNode;
  more: React.ReactNode;
  /** Archive / Restore for each assigned period (server-rendered buttons). */
  rowActions: Record<string, React.ReactNode>;
  /** Who wasn't given it, by assigned period (server-rendered). */
  notGiven: Record<string, React.ReactNode>;
}) {
  const assigned = periods.length;
  const live = periods.filter((p) => !p.archived);
  const watched = students.filter((s) => s.status === "watched").length;
  const finished = students.filter((s) => s.finishedAt !== null).length;
  const graded = questions.filter((q) => q.kind !== "reflection" && q.graded).length;
  const [categoryId, setCategoryId] = useState(video.categoryId);
  // Only graded questions need a category; a video with none isn't graded.
  const category = graded > 0 ? { courseId, activityId, categories, value: categoryId, onSaved: setCategoryId } : null;
  const statuses: Record<VideoTab, TabStatus> = {
    video: {
      tone: video.source === "needed" ? "warn" : "done",
      text: [
        SOURCE_LABELS[video.source],
        video.durationSeconds ? formatTime(video.durationSeconds) : null,
        questions.length ? `${questions.length} ${questions.length === 1 ? "question" : "questions"}` : "No questions",
      ]
        .filter(Boolean)
        .join(" · "),
    },
    settings: { tone: "done", text: videoSettingsSummary({ ...video, graded: graded > 0 }) },
    periods: assigned === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: videoStatusTag(live.length) },
    results:
      assigned === 0
        ? { tone: "todo", text: "Opens once assigned" }
        : questions.length
          ? { tone: "done", text: `${finished} of ${students.length} finished` }
          : { tone: "done", text: `${watched} of ${students.length} watched` },
  };
  const tabs = [...VIDEO_TABS];
  return (
    <BuilderShell
      notice={notice}
      kind="video"
      breadcrumb={breadcrumb}
      title={video.title}
      saveTitle={(t) => saveVideoSettings(courseId, video.id, { title: t })}
      assigned={assigned}
      statusText={videoStatusTag(live.length)}
      archived={video.archived}
      preview={{ href: null, label: "", missing: "" }}
      tabs={tabs}
      labels={VIDEO_TAB_LABELS}
      initialTab={initialTab}
      isNew={isNew}
      showTip={showTip}
      statuses={statuses}
      more={more}
      primary={null}
      note={
        pending.waiting > 0 || video.problemAt ? (
          <>
            {pending.waiting > 0 && <PendingChanges courseId={courseId} videoId={video.id} students={pending.students} />}
            {video.problemAt && (
              <LinkProblem courseId={courseId} videoId={video.id} since={video.problemAt} excused={periods.some((p) => p.excused)} />
            )}
          </>
        ) : undefined
      }
      panels={{
        video: <VideoTabPanel courseId={courseId} video={video} questions={questions} skills={skills} teacherId={teacherId} />,
        settings: (
          <SettingsPanel
            semesterRow={<SemesterRow courseId={courseId} activityId={activityId} semester={semester} disabled={video.archived} />}
            courseId={courseId}
            video={video}
            activityId={activityId}
            questions={questions}
            categories={categories}
            defaultCategoryId={defaultCategoryId}
            category={categoryId}
            onCategorySaved={setCategoryId}
          />
        ),
        periods: <PeriodsPanel courseId={courseId} video={video} periods={periods} unassigned={unassigned} rowActions={rowActions} category={category} canvasDue={canvasDue} />,
        results: (
          <ResultsPanel
            courseId={courseId}
            video={video}
            periods={periods}
            students={students}
            questions={questions}
            answers={answers}
            watchCounts={watchCounts}
            now={now}
            teacherEmail={teacherEmail}
            notGiven={notGiven}
          />
        ),
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Video & questions

function VideoTabPanel({
  courseId,
  video,
  questions,
  skills,
  teacherId,
}: {
  courseId: string;
  video: TeacherVideo;
  questions: TeacherQuestion[];
  skills: VideoSkill[];
  teacherId: string;
}) {
  const router = useRouter();
  const player = useRef<PlayerHandle>(null);
  const [now, setNow] = useState(video.startSeconds ?? 0);
  // What the side panel shows: a question being edited, a new one, the bank, or nothing.
  const [panel, setPanel] = useState<{ kind: "edit"; id: string; added?: boolean } | { kind: "new"; at: number } | { kind: "bank"; at: number } | null>(null);
  const range = playRange(video);
  const selected = panel?.kind === "edit" ? (questions.find((q) => q.id === panel.id) ?? null) : null;
  const select = (id: string) => {
    setPanel({ kind: "edit", id });
    const q = questions.find((x) => x.id === id);
    if (q) player.current?.seek(q.at);
  };
  const reported = useRef(false);
  const disabled = video.archived;
  const needed = video.source === "needed";
  const wasWorth = video.fromCanvas?.quiz ? video.fromCanvas.points : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-3">
        {needed ? (
          <VideoNeeded courseId={courseId} videoId={video.id} quiz={video.fromCanvas?.quiz ?? false} points={wasWorth} questions={questions.length} />
        ) : (
        <>
        <VideoPlayer
          ref={player}
          key={video.url}
          video={video}
          limitSkips={false}
          questions={questions.map((q) => ({ id: q.id, at: q.at, done: true }))}
          onTick={(t) => setNow(t.time)}
          onDuration={(d) => {
            const whole = Math.round(d);
            if (reported.current || whole === video.durationSeconds || disabled) return;
            reported.current = true;
            void saveVideoLength(courseId, video.id, whole).then((r) => {
              if (r.ok) router.refresh();
            });
          }}
        />
        <p className="text-sm text-slate-600">
          {SOURCE_LABELS[video.source]}
          {video.durationSeconds !== null && ` · ${formatTime(video.durationSeconds)} long`} ·{" "}
          <a href={video.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
            Open the original
          </a>
        </p>
        </>
        )}
        <section aria-labelledby="video-questions" className={`space-y-3 ${needed ? "pt-3" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="video-questions" className="text-xl font-bold text-slate-900">
              Questions{questions.length ? ` (${questions.length})` : ""}
            </h2>
            {video.source !== "drive" && !disabled && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primaryButtonClass}
                  onClick={() => {
                    player.current?.pause();
                    setPanel({ kind: "new", at: Math.round(Math.max(now, range.start)) });
                  }}
                  data-testid="add-question"
                >
                  {needed ? "+ Add question" : `+ Add question at ${formatTime(Math.round(Math.max(now, range.start)))}`}
                </button>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => {
                    player.current?.pause();
                    setPanel({ kind: "bank", at: Math.round(Math.max(now, range.start)) });
                  }}
                  data-testid="pick-question"
                >
                  Pick from question bank
                </button>
              </div>
            )}
          </div>
          {video.source !== "drive" && questions.length > 0 && (
            <QuestionTimeline
              courseId={courseId}
              questions={questions}
              range={range}
              current={now}
              selectedId={selected?.id ?? null}
              onSelect={select}
              disabled={disabled}
            />
          )}
          <QuestionList questions={questions} selectedId={selected?.id ?? null} onSelect={select} />
          {questions.length === 0 && (
            <p className="empty-state p-4 text-sm" data-testid="video-no-questions">
              {video.source === "drive"
                ? "Google Drive videos can't have questions: Drive's player can't be paused for them. Students can watch it, and it isn't graded."
                : needed
                ? "You can write its questions now, each with the time it pauses the video, or wait until the video is here."
                : video.fromCanvas?.quiz
                ? `In Canvas this video had questions${wasWorth ? `, worth ${pointsText(wasWorth)}` : ""}. Canvas Studio leaves them out of the file, so add them here. Pause where you want one, then + Add question.`
                : "Students can watch this video, but it won't count toward the grade until you add a question. Pause where you want one, then + Add question."}
            </p>
          )}
        </section>
        {!disabled && !needed && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <ReplaceVideo courseId={courseId} videoId={video.id} />
          </div>
        )}
      </div>

      <div className="space-y-5">
        {panel?.kind === "edit" && selected && (
          <QuestionEditor
            key={selected.id}
            courseId={courseId}
            videoId={video.id}
            question={selected}
            newAt={selected.at}
            all={questions}
            skills={skills}
            range={range}
            teacherId={teacherId}
            justAdded={panel.added === true}
            onDone={() => setPanel(null)}
            onSaved={(id) => setPanel({ kind: "edit", id })}
          />
        )}
        {panel?.kind === "new" && (
          <QuestionEditor
            key={`new-${panel.at}`}
            courseId={courseId}
            videoId={video.id}
            question={null}
            newAt={panel.at}
            all={questions}
            skills={skills}
            range={range}
            teacherId={teacherId}
            onDone={() => setPanel(null)}
            onSaved={(id) => setPanel({ kind: "edit", id, added: true })}
          />
        )}
        {panel?.kind === "bank" && (
          <PickFromBank courseId={courseId} videoId={video.id} skills={skills} at={panel.at} onDone={() => setPanel(null)} />
        )}
        {!panel && (
          <>
            {video.source !== "drive" && !needed && <TrimFields courseId={courseId} video={video} disabled={disabled} />}
            <NoteField courseId={courseId} video={video} disabled={disabled} />
          </>
        )}
      </div>
    </div>
  );
}

type Trim = { start: number | null; end: number | null };
const trimText = ({ start, end }: Trim) =>
  start === null && end === null ? "The whole video" : `${formatTime(start ?? 0)} to ${end === null ? "the end" : formatTime(end)}`;
const trimSpec = (video: TeacherVideo): FieldSpec<Trim> => ({
  key: "trim",
  op: "settings",
  saved: { start: video.startSeconds || null, end: video.endSeconds },
  send: (v) => ({ start_seconds: v.start, end_seconds: v.end }),
  read: (sent) => {
    const v = sent as { start_seconds: number | null; end_seconds: number | null };
    return { start: v.start_seconds, end: v.end_seconds };
  },
  lines: (was, now) => [{ label: "What plays", was: trimText(was), now: trimText(now) }],
});

function TrimFields({ courseId, video, disabled }: { courseId: string; video: TeacherVideo; disabled: boolean }) {
  const id = useId();
  const hold = useHold(trimSpec(video));
  const [start, setStart] = useState(hold.start.start ? formatTime(hold.start.start) : "");
  const [end, setEnd] = useState(hold.start.end ? formatTime(hold.start.end) : "");
  const [on, setOn] = useState(hold.start.start !== null || hold.start.end !== null);
  const save = useAutosave((v: Trim) => saveVideoSettings(courseId, video.id, { start_seconds: v.start, end_seconds: v.end }), { hold });
  const s = parseTime(start);
  const e = parseTime(end);
  const unreadable = (start.trim() !== "" && s === null) || (end.trim() !== "" && e === null);
  const problem = unreadable ? "Use times like 1:30 or 12:05." : trimProblem(s, e, video.durationSeconds);
  const commit = () => {
    if (!problem) save.saveNow({ start: s && s > 0 ? s : null, end: e });
  };
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-semibold text-slate-900">Play only part of it</legend>
      <label className="flex items-center gap-2 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={on}
          onChange={(ev) => {
            setOn(ev.target.checked);
            if (!ev.target.checked) {
              setStart("");
              setEnd("");
              save.saveNow({ start: null, end: null });
            }
          }}
          className="size-4"
        />
        Students watch only part of the video
      </label>
      {on && (
        <div className="flex flex-wrap items-end gap-3 pl-6">
          <label htmlFor={`${id}-start`} className="block text-sm text-slate-700">
            Start at
            <input
              id={`${id}-start`}
              value={start}
              onChange={(ev) => setStart(ev.target.value)}
              onBlur={commit}
              placeholder="0:00"
              className={`${inputClass} w-24`}
              data-testid="trim-start"
            />
          </label>
          <label htmlFor={`${id}-end`} className="block text-sm text-slate-700">
            Stop at
            <input
              id={`${id}-end`}
              value={end}
              onChange={(ev) => setEnd(ev.target.value)}
              onBlur={commit}
              placeholder={video.durationSeconds ? formatTime(video.durationSeconds) : "the end"}
              className={`${inputClass} w-24`}
              data-testid="trim-end"
            />
          </label>
          {problem ? (
            <p role="alert" className="text-sm text-red-700">
              {problem}
            </p>
          ) : (
            <SavedCheck state={save.state} error={save.error} />
          )}
        </div>
      )}
    </fieldset>
  );
}

function NoteField({ courseId, video, disabled }: { courseId: string; video: TeacherVideo; disabled: boolean }) {
  const id = useId();
  const hold = useHold({ ...settingSpec("note", "Note to students", video.note, (v) => v), lines: (was: string, now: string) => [changeLine("Note to students", was, now)] });
  const [note, setNote] = useState(hold.start);
  const save = useAutosave((v: string) => saveVideoSettings(courseId, video.id, { note: v }), { delay: 1000, hold });
  return (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-slate-900">
          Note to students
        </label>
        <SavedCheck state={save.state} error={save.error} />
      </div>
      <p className="text-xs text-slate-600">Shown above the video. Optional.</p>
      <textarea
        id={id}
        value={note}
        disabled={disabled}
        maxLength={5000}
        rows={3}
        onChange={(e) => {
          setNote(e.target.value);
          save.schedule(e.target.value);
        }}
        onBlur={() => save.saveNow(note)}
        placeholder="Watch with your notes out. We'll use the graph on Thursday."
        className={inputClass}
        data-testid="video-note"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings

const SKIP_CHOICES: [SkipMode, string][] = [
  ["watched", "Only to parts they've already watched"],
  ["free", "Skip freely"],
];

function SettingsPanel({
  semesterRow,
  courseId,
  video,
  activityId,
  questions,
  categories,
  defaultCategoryId,
  category: savedCategory,
  onCategorySaved,
}: {
  semesterRow: React.ReactNode;
  courseId: string;
  video: TeacherVideo;
  activityId: string;
  questions: TeacherQuestion[];
  categories: { id: string; name: string }[];
  defaultCategoryId: string | null;
  category: string | null;
  onCategorySaved: (categoryId: string | null) => void;
}) {
  const work = useOpenWork();
  const hold = {
    skipMode: holdFor(work, settingSpec<SkipMode>("skip_mode", "Skipping ahead", video.skipMode, (v) => labelOf(SKIP_CHOICES, v))),
    maxSpeed: holdFor(work, settingSpec("max_speed", "Fastest playback speed", video.maxSpeed, (v) => `${v}×`)),
    captionsOn: holdFor(work, settingSpec("captions_on", "Captions on to start", video.captionsOn, onOff)),
    tries: holdFor(
      work,
      settingSpec("tries_per_question", "Tries per question", video.triesPerQuestion, (v) => TRIES_CHOICES.find(([value]) => value === triesValue(v))?.[1] ?? String(v)),
    ),
    credit: holdFor(
      work,
      settingSpec<LaterTryCredit>("later_try_credit", "A right answer on a later try earns", video.pendingCredit ?? video.laterTryCredit, (v) => CREDIT_LABELS[v]),
    ),
    showAnswerAfter: holdFor(work, settingSpec("show_answer_after", "Show the right answer after the last try", video.showAnswerAfter, onOff)),
    rewatch: holdFor(work, settingSpec("rewatch_with_answers", "Rewatch with answers after finishing", video.rewatchWithAnswers, onOff)),
    category: holdFor(work, categorySpec(savedCategory, categories)),
  };
  useSettled(Object.values(hold));
  const [values, setValues] = useState(() => ({
    skipMode: hold.skipMode.start,
    maxSpeed: hold.maxSpeed.start,
    captionsOn: hold.captionsOn.start,
    triesPerQuestion: hold.tries.start,
    laterTryCredit: hold.credit.start,
    showAnswerAfter: hold.showAnswerAfter.start,
    rewatchWithAnswers: hold.rewatch.start,
  }));
  // What was picked here, until it's saved (or refused).
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const category = pickedCategory ?? (hold.category.edit ? hold.category.start : savedCategory) ?? "";
  const changed = videoSettingsNotDefault(values);
  const tag = (k: Parameters<typeof changed.has>[0]) => (changed.has(k) ? <NotDefault /> : null);
  const speedId = useId();
  const triesId = useId();
  const categoryId = useId();
  const speed = useAutosave((v: number) => saveVideoSettings(courseId, video.id, { max_speed: v }), { hold: hold.maxSpeed });
  const tries = useAutosave((v: number | null) => saveVideoSettings(courseId, video.id, { tries_per_question: v }), { hold: hold.tries });
  const cat = useAutosave(async (v: string | null) => {
    const r = await setVideoCategory(courseId, activityId, v);
    if (!r.error) onCategorySaved(v);
    setPickedCategory(null);
    return r;
  }, { hold: hold.category });
  const disabled = video.archived;
  const graded = questions.filter((q) => q.kind !== "reflection" && q.graded).length;
  const hasQuestions = questions.length > 0 && video.source !== "drive";
  return (
    <div className="divide-y divide-slate-100">
      <Row label="Counts toward the grade" hint="Score = points from graded questions ÷ points possible. Done = every question answered.">
        <p className="text-sm text-slate-700" data-testid="video-graded">
          {gradedText(graded, questions.length, video.source)}
        </p>
      </Row>
      {categories.length > 0 && (
        <Row
          label="Grade category"
          htmlFor={categoryId}
          tag={(category || null) !== defaultCategoryId ? <NotDefault /> : null}
          saved={<SavedCheck state={cat.state} error={cat.error} />}
        >
          <select
            id={categoryId}
            value={category}
            disabled={disabled}
            onChange={(e) => {
              setPickedCategory(e.target.value);
              cat.saveNow(e.target.value || null);
            }}
            className={`${inputClass} mt-0 w-56`}
            data-testid="video-category"
          >
            {/* Graded questions keep the video in a category. */}
            {(graded === 0 || category === "") && <option value="">{graded === 0 ? "No category" : "Choose a category"}</option>}
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      {graded > 0 && semesterRow}
      {hasQuestions && (
        <>
          <Row
            label="Tries per question"
            htmlFor={triesId}
            hint="Extra tries for one student: on the Results tab."
            tag={tag("triesPerQuestion")}
            saved={<SavedCheck state={tries.state} error={tries.error} />}
          >
            <select
              id={triesId}
              value={triesValue(values.triesPerQuestion)}
              disabled={disabled}
              onChange={(e) => {
                const v = triesFromValue(e.target.value);
                setValues((x) => ({ ...x, triesPerQuestion: v }));
                tries.saveNow(v);
              }}
              className={`${inputClass} mt-0 w-40`}
              data-testid="video-tries"
            >
              {TRIES_CHOICES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Row>
          <ChoiceField<LaterTryCredit>
            legend="A right answer on a later try earns"
            hint={video.pendingCredit ? "Not applied yet: apply it at the top of the page." : questions.some((q) => q.answered > 0) ? "Students have answered: a change waits until you apply it." : undefined}
            value={values.laterTryCredit}
            choices={(["full", "half", "none"] as const).map((c) => [c, CREDIT_LABELS[c]] as [LaterTryCredit, string])}
            save={(v) => saveVideoSettings(courseId, video.id, { later_try_credit: v })}
            hold={hold.credit}
            onChange={(v) => setValues((x) => ({ ...x, laterTryCredit: v }))}
            disabled={disabled}
            tag={tag("laterTryCredit")}
            testId="video-credit"
          />
          <SwitchField
            label="Show the right answer after the last try"
            value={values.showAnswerAfter}
            save={(v) => saveVideoSettings(courseId, video.id, { show_answer_after: v })}
            hold={hold.showAnswerAfter}
            onChange={(v) => setValues((x) => ({ ...x, showAnswerAfter: v }))}
            disabled={disabled}
            tag={tag("showAnswerAfter")}
            testId="video-show-answer"
          />
          <SwitchField
            label="Rewatch with answers after finishing"
            hint="Students see every right answer once they've finished. Their score doesn't change."
            value={values.rewatchWithAnswers}
            save={(v) => saveVideoSettings(courseId, video.id, { rewatch_with_answers: v })}
            hold={hold.rewatch}
            onChange={(v) => setValues((x) => ({ ...x, rewatchWithAnswers: v }))}
            disabled={disabled}
            tag={tag("rewatchWithAnswers")}
            testId="video-rewatch-answers"
          />
        </>
      )}
      <ChoiceField<SkipMode>
        legend="Skipping ahead"
        value={values.skipMode}
        choices={SKIP_CHOICES}
        save={(v) => saveVideoSettings(courseId, video.id, { skip_mode: v })}
        hold={hold.skipMode}
        onChange={(v) => setValues((x) => ({ ...x, skipMode: v }))}
        disabled={disabled}
        tag={tag("skipMode")}
        testId="video-skip"
      />
      <Row label="Fastest playback speed" htmlFor={speedId} tag={tag("maxSpeed")} saved={<SavedCheck state={speed.state} error={speed.error} />}>
        <select
          id={speedId}
          value={values.maxSpeed}
          disabled={disabled}
          onChange={(e) => {
            const v = Number(e.target.value);
            setValues((x) => ({ ...x, maxSpeed: v }));
            speed.saveNow(v);
          }}
          className={`${inputClass} mt-0 w-32`}
          data-testid="video-max-speed"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s === 1 ? "1× (normal only)" : `${s}×`}
            </option>
          ))}
        </select>
      </Row>
      <SwitchField
        label="Captions on to start"
        hint="When the video has captions. Students can turn them off."
        value={values.captionsOn}
        save={(v) => saveVideoSettings(courseId, video.id, { captions_on: v })}
        hold={hold.captionsOn}
        onChange={(v) => setValues((x) => ({ ...x, captionsOn: v }))}
        disabled={disabled}
        tag={tag("captionsOn")}
        testId="video-captions"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Periods & dates

function PeriodsPanel({
  courseId,
  video,
  periods,
  unassigned,
  rowActions,
  category,
  canvasDue,
}: {
  category: Category | null;
  canvasDue: string | null;
  courseId: string;
  video: TeacherVideo;
  periods: VideoPeriodRow[];
  unassigned: { id: string; label: string }[];
  rowActions: Record<string, React.ReactNode>;
}) {
  return (
    <div className="space-y-6">
      {periods.length > 0 && (
        <section aria-labelledby="video-assigned">
          <h2 id="video-assigned" className="text-xl font-bold text-slate-900">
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
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <AssignedRow key={`${p.id}:${p.opensAt}:${p.dueAt}`} courseId={courseId} row={p} disabled={video.archived} actions={rowActions[p.id]} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-600">Not graded, so there&rsquo;s no late penalty. Due times show on students&rsquo; Home.</p>
        </section>
      )}
      {video.source === "needed" && (
        <p className="empty-state p-4 text-sm" data-testid="video-needed-first">
          Add its video on the Video &amp; questions tab first. Then you can assign it.
        </p>
      )}
      {!video.archived && video.source !== "needed" && unassigned.length > 0 && <AssignPlanner courseId={courseId} videoId={video.id} unassigned={unassigned} first={periods.length === 0} category={category} canvasDue={canvasDue} />}
      {!video.archived && unassigned.length === 0 && periods.length > 0 && (
        <p className="text-sm text-slate-600">Assigned to every period of this class.</p>
      )}
      {!video.archived && unassigned.length === 0 && periods.length === 0 && (
        <p className="text-sm text-slate-600">This class has no periods yet. Add one on the Students tab, then come back to assign the video.</p>
      )}
      {video.archived && <p className="text-sm text-slate-600">This video is archived. Unarchive it (More) to change its periods.</p>}
    </div>
  );
}

function AssignedRow({ courseId, row, disabled, actions }: { courseId: string; row: VideoPeriodRow; disabled: boolean; actions: React.ReactNode }) {
  const [noOpens, setNoOpens] = useState(false);
  const work = useWorkDates({ opensAt: row.opensAt, dueAt: row.dueAt }, (d, was) => saveVideoPeriod(courseId, row.id, d, was));
  const { opensAt, dueAt } = work.dates;
  const problem = dueAt && Date.parse(dueAt) <= Date.parse(opensAt) ? "The due time has to be after it opens." : null;
  const change = (next: { opensAt: string | null; dueAt: string | null }) => {
    setNoOpens(!next.opensAt);
    if (next.opensAt) work.change({ opensAt: next.opensAt, dueAt: next.dueAt });
  };
  const off = disabled || row.archived;
  return (
    <>
      <tr data-testid={`video-period-${row.label}`}>
        <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap text-slate-900">
          {row.label}
          {row.archived && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-600">Archived</span>}
        </th>
        <td className="px-3 py-2">
          <DateTimeInput label={`Opens for ${row.label}`} value={opensAt} disabled={off} onChange={(v) => change({ opensAt: v, dueAt })} />
        </td>
        <td className="px-3 py-2">
          <DateTimeInput
            label={`Due for ${row.label}`}
            value={dueAt}
            disabled={off}
            placeholder="No due date"
            onChange={(v) => change({ opensAt, dueAt: v })}
            testId={`video-due-${row.label}`}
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
        <td colSpan={4} className="px-3 pb-3">
          <AssignedWho courseId={courseId} assignmentId={row.id} periodId={row.periodId} label={row.label} usual={row} disabled={off} />
        </td>
      </tr>
      {!off && <ConfirmDatesRow columns={4} label={row.label} work={work} problem={noOpens ? "Choose when it opens." : problem} onCancel={() => setNoOpens(false)} />}
    </>
  );
}

/** Its place in the gradebook (graded questions only), for the assign step. */
type Category = {
  courseId: string;
  activityId: string;
  categories: CategoryChoice[];
  value: string | null;
  onSaved: (categoryId: string) => void;
};

function AssignPlanner({
  courseId,
  videoId,
  unassigned,
  first,
  category,
  canvasDue,
}: {
  canvasDue: string | null;
  courseId: string;
  videoId: string;
  unassigned: { id: string; label: string }[];
  first: boolean;
  category: Category | null;
}) {
  const needsCategory = category !== null && category.categories.length > 0 && category.value === null;
  // Asked for here when it had none; it stays so the pick can be seen and changed.
  const [asked, setAsked] = useState(false);
  if (needsCategory && !asked) setAsked(true);
  const assigned = useAssignedToast(courseId, "video");
  const [now] = useState(() => Date.now());
  // Nothing ticked in advance: the teacher picks who gets it.
  const who = useWhoPlan("video");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(unassigned.flatMap((p) => (p.id === who.start ? [p.id] : []))));
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(canvasDue);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const n = chosen.size;
  const picked = unassigned.filter((p) => chosen.has(p.id));
  const rows = unassigned.filter((p) => chosen.has(p.id)).map((p) => ({ label: p.label, opensAt, dueAt }));
  const submit = () => {
    if (n === 0) return;
    const opens = opensAt ?? new Date().toISOString();
    if (dueAt && Date.parse(dueAt) <= Date.parse(opens)) {
      setError("The due time has to be after it opens.");
      return;
    }
    setDone(false);
    setError(null);
    startTransition(async () => {
      const r = await assignVideo(
        courseId,
        videoId,
        [...chosen].map((periodId) => ({ periodId, opensAt: opens, dueAt, ...who.payload(periodId, { opensAt: opens, dueAt }) })),
      );
      if (r.error) setError(r.error);
      if (r.assigned) {
        setDone(true);
        assigned(r.message ?? `Assigned to ${r.assigned} ${r.assigned === 1 ? "period" : "periods"}`, r.assignedIds ?? []);
      }
    });
  };
  return (
    <section aria-labelledby="video-assign" className="space-y-4 panel p-5" data-testid="video-assign">
      <h2 id="video-assign" className="panel-title">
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
          <DateTimeInput label="Opens" value={opensAt} onChange={setOpensAt} placeholder="Now" testId="video-assign-opens" />
        </div>
        <div>
          <p className="text-sm text-slate-700">Due (optional)</p>
          <DateTimeInput label="Due" value={dueAt} onChange={setDueAt} placeholder="No due date" testId="video-assign-due" />
        </div>
      </div>
      <WhoTable plan={who} periods={picked} />
      {picked.length > 0 && <NeverSeeIt plan={who} />}
      {canvasDue && dueAt === canvasDue && <CanvasDueNote dueAt={canvasDue} />}
      {asked && category && <GradeCategoryRow {...category} />}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <MissingDue rows={rows} now={now} />
      {needsCategory ? (
        <button type="button" className={primaryButtonClass} disabled data-testid="video-assign-submit">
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
          where={{ courseId, kind: "video", itemId: videoId }}
          testId="video-assign-submit"
        />
      )}
      {who.popUp}
    </section>
  );
}
