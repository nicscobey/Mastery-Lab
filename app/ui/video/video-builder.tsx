"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { DateTimeInput } from "@/app/ui/assessment-periods";
import { ChoiceField, NotDefault, Row, SwitchField } from "@/app/ui/assessment-settings";
import { BuilderShell } from "@/app/ui/builder-shell";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useToast } from "@/app/ui/toast";
import { VideoLinkField, type CheckedVideo } from "@/app/ui/video-link-field";
import { VideoPlayer } from "@/app/ui/video/video-player";
import type { TabStatus } from "@/lib/assessment-page";
import { assignVideo, replaceVideo, saveVideoLength, saveVideoPeriod, saveVideoSettings } from "@/lib/video-actions";
import type { TeacherVideo, VideoPeriodRow, VideoStudentRow } from "@/lib/video-data";
import {
  formatTime,
  parseTime,
  playRange,
  SOURCE_LABELS,
  SPEEDS,
  trimProblem,
  VIDEO_STATUS_LABELS,
  VIDEO_TAB_LABELS,
  VIDEO_TABS,
  videoSettingsNotDefault,
  videoSettingsSummary,
  videoStatusTag,
  watchedSoFar,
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
  isNew,
  showTip,
  more,
  rowActions,
}: {
  courseId: string;
  breadcrumb: React.ReactNode;
  video: TeacherVideo;
  periods: VideoPeriodRow[];
  /** The class's live periods it isn't assigned to yet. */
  unassigned: { id: string; label: string }[];
  students: VideoStudentRow[];
  initialTab: VideoTab;
  isNew: boolean;
  showTip: boolean;
  more: React.ReactNode;
  /** Archive / Restore for each assigned period (server-rendered buttons). */
  rowActions: Record<string, React.ReactNode>;
}) {
  const assigned = periods.length;
  const live = periods.filter((p) => !p.archived);
  const watched = students.filter((s) => s.status === "watched").length;
  const statuses: Record<VideoTab, TabStatus> = {
    video: {
      tone: "done",
      text: [SOURCE_LABELS[video.source], video.durationSeconds ? formatTime(video.durationSeconds) : null].filter(Boolean).join(" · "),
    },
    settings: { tone: "done", text: videoSettingsSummary(video) },
    periods: assigned === 0 ? { tone: "todo", text: "Not assigned yet" } : { tone: "done", text: videoStatusTag(live.length) },
    results:
      assigned === 0
        ? { tone: "todo", text: "Opens once assigned" }
        : { tone: "done", text: `${watched} of ${students.length} watched` },
  };
  const tabs = [...VIDEO_TABS];
  return (
    <BuilderShell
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
      panels={{
        video: <VideoTabPanel courseId={courseId} video={video} />,
        settings: <SettingsPanel courseId={courseId} video={video} />,
        periods: <PeriodsPanel courseId={courseId} video={video} periods={periods} unassigned={unassigned} rowActions={rowActions} />,
        results: <ResultsPanel video={video} periods={periods} students={students} />,
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Video & questions

function VideoTabPanel({ courseId, video }: { courseId: string; video: TeacherVideo }) {
  const router = useRouter();
  const toast = useToast();
  const reported = useRef(false);
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState<CheckedVideo | null>(null);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const disabled = video.archived;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="space-y-3">
        <VideoPlayer
          key={video.url}
          video={video}
          limitSkips={false}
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
        {!disabled && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            {!replacing ? (
              <button type="button" className={secondaryButtonClass} onClick={() => setReplacing(true)} data-testid="replace-video">
                Replace the video
              </button>
            ) : (
              <div className="space-y-3">
                <VideoLinkField label="New video link" autoFocus onChecked={setReplacement} />
                <p className="text-xs text-slate-600">The title, settings, periods and students&rsquo; progress stay. A trim is cleared.</p>
                {replaceError && (
                  <p role="alert" className="text-sm text-red-700">
                    {replaceError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primaryButtonClass}
                    disabled={!replacement || pending}
                    onClick={() =>
                      startTransition(async () => {
                        if (!replacement) return;
                        setReplaceError(null);
                        const r = await replaceVideo(courseId, video.id, {
                          link: replacement.link,
                          thumbnailUrl: replacement.thumbnailUrl,
                          durationSeconds: replacement.durationSeconds,
                        });
                        if (r.error) setReplaceError(r.error);
                        else {
                          setReplacing(false);
                          toast({ message: r.message ?? "Video replaced" });
                          router.refresh();
                        }
                      })
                    }
                  >
                    {pending ? "Replacing…" : "Use this video"}
                  </button>
                  <button type="button" className={secondaryButtonClass} onClick={() => setReplacing(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="space-y-5">
        {video.source !== "drive" && <TrimFields courseId={courseId} video={video} disabled={disabled} />}
        <NoteField courseId={courseId} video={video} disabled={disabled} />
        <section aria-labelledby="video-questions" className="rounded-lg border border-dashed border-slate-300 bg-white p-4">
          <h2 id="video-questions" className="text-sm font-semibold text-slate-900">
            Questions
          </h2>
          <p className="mt-1 text-sm text-slate-600" data-testid="video-no-questions">
            {video.source === "drive"
              ? "Google Drive videos can't have questions: Drive's player can't be paused for them. Students can watch it, and it isn't graded."
              : "Students can watch this video, but it won't count toward the grade until you add a question."}
          </p>
        </section>
      </div>
    </div>
  );
}

function TrimFields({ courseId, video, disabled }: { courseId: string; video: TeacherVideo; disabled: boolean }) {
  const id = useId();
  const [start, setStart] = useState(video.startSeconds ? formatTime(video.startSeconds) : "");
  const [end, setEnd] = useState(video.endSeconds ? formatTime(video.endSeconds) : "");
  const [on, setOn] = useState(video.startSeconds !== null || video.endSeconds !== null);
  const save = useAutosave((v: { start: number | null; end: number | null }) =>
    saveVideoSettings(courseId, video.id, { start_seconds: v.start, end_seconds: v.end }),
  );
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
  const [note, setNote] = useState(video.note);
  const save = useAutosave((v: string) => saveVideoSettings(courseId, video.id, { note: v }), { delay: 1000 });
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

function SettingsPanel({ courseId, video }: { courseId: string; video: TeacherVideo }) {
  const [values, setValues] = useState({ skipMode: video.skipMode, maxSpeed: video.maxSpeed, captionsOn: video.captionsOn });
  const changed = videoSettingsNotDefault(values);
  const tag = (k: "skipMode" | "maxSpeed" | "captionsOn") => (changed.has(k) ? <NotDefault /> : null);
  const speedId = useId();
  const speed = useAutosave((v: number) => saveVideoSettings(courseId, video.id, { max_speed: v }));
  const disabled = video.archived;
  return (
    <div className="divide-y divide-slate-100">
      <Row label="Counts toward the grade" hint="A video counts once it has a graded question.">
        <p className="text-sm text-slate-700" data-testid="video-graded">
          Not graded: it has no questions yet. Watching alone earns nothing.
        </p>
      </Row>
      <ChoiceField<SkipMode>
        legend="Skipping ahead"
        value={values.skipMode}
        choices={[
          ["watched", "Only to parts they've already watched"],
          ["free", "Skip freely"],
        ]}
        save={(v) => saveVideoSettings(courseId, video.id, { skip_mode: v })}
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
}: {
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
          <h2 id="video-assigned" className="text-sm font-semibold text-slate-900">
            Assigned
          </h2>
          <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Period
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Opens
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Due
                  </th>
                  <th scope="col" className="px-3 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periods.map((p) => (
                  <AssignedRow key={`${p.id}:${p.opensAt}:${p.dueAt}`} courseId={courseId} row={p} disabled={video.archived} actions={rowActions[p.id]} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-600">Not graded, so there&rsquo;s no late penalty. Due times show on students&rsquo; Home.</p>
        </section>
      )}
      {!video.archived && unassigned.length > 0 && <AssignPlanner courseId={courseId} videoId={video.id} unassigned={unassigned} first={periods.length === 0} />}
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
  const [opensAt, setOpensAt] = useState(row.opensAt);
  const [dueAt, setDueAt] = useState<string | null>(row.dueAt);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useAutosave((v: { opensAt: string; dueAt: string | null }) => saveVideoPeriod(courseId, row.id, v));
  const change = (next: { opensAt: string | null; dueAt: string | null }) => {
    if (!next.opensAt) {
      setProblem("Choose when it opens.");
      return;
    }
    setOpensAt(next.opensAt);
    setDueAt(next.dueAt);
    if (next.dueAt && Date.parse(next.dueAt) <= Date.parse(next.opensAt)) {
      setProblem("The due time has to be after it opens.");
      return;
    }
    setProblem(null);
    save.saveNow({ opensAt: next.opensAt, dueAt: next.dueAt });
  };
  const off = disabled || row.archived;
  return (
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
        {problem ? (
          <p role="alert" className="mt-1 text-xs text-red-700">
            {problem}
          </p>
        ) : (
          <SavedCheck state={save.state} error={save.error} />
        )}
      </td>
      <td className="px-3 py-2 text-right">{actions}</td>
    </tr>
  );
}

function AssignPlanner({ courseId, videoId, unassigned, first }: { courseId: string; videoId: string; unassigned: { id: string; label: string }[]; first: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(first ? unassigned.map((p) => p.id) : []));
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const n = chosen.size;
  const label = n === 0 ? "Choose periods" : `Assign to ${n} ${n === 1 ? "period" : "periods"}`;
  const submit = () => {
    if (n === 0) return;
    const opens = opensAt ?? new Date().toISOString();
    if (dueAt && Date.parse(dueAt) <= Date.parse(opens)) {
      setError("The due time has to be after it opens.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const r = await assignVideo(
        courseId,
        videoId,
        [...chosen].map((periodId) => ({ periodId, opensAt: opens, dueAt })),
      );
      if (r.error) setError(r.error);
      if (r.assigned) {
        toast({ message: r.message ?? `Assigned to ${r.assigned} ${r.assigned === 1 ? "period" : "periods"}` });
        router.refresh();
      }
    });
  };
  return (
    <section aria-labelledby="video-assign" className="space-y-4 rounded-lg border border-slate-200 bg-white p-4" data-testid="video-assign">
      <h2 id="video-assign" className="text-sm font-semibold text-slate-900">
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
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="button" className={primaryButtonClass} disabled={n === 0 || pending} onClick={submit} data-testid="video-assign-submit">
        {pending ? "Assigning…" : label}
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Results

function ResultsPanel({ video, periods, students }: { video: TeacherVideo; periods: VideoPeriodRow[]; students: VideoStudentRow[] }) {
  const [period, setPeriod] = useState("all");
  const shown = useMemo(() => (period === "all" ? students : students.filter((s) => s.periodId === period)), [period, students]);
  if (periods.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600" data-testid="video-results-empty">
        Opens once assigned. Assign the video on Periods &amp; dates, and each student&rsquo;s progress shows here.
      </p>
    );
  }
  const range = playRange(video);
  const count = (s: VideoStudentRow["status"]) => shown.filter((x) => x.status === s).length;
  const labelFor = new Map(periods.map((p) => [p.periodId, p.label]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <dl className="grid grid-cols-3 gap-3 text-center">
          {(["watched", "in_progress", "not_started"] as const).map((s) => (
            <div key={s} className="rounded-lg border border-slate-200 bg-white px-4 py-2">
              <dt className="text-xs text-slate-600">{VIDEO_STATUS_LABELS[s]}</dt>
              <dd className="text-xl font-semibold text-slate-900" data-testid={`video-count-${s}`}>
                {count(s)}
              </dd>
            </div>
          ))}
        </dl>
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
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-slate-600">No students in {period === "all" ? "these periods" : "this period"} yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Student
                </th>
                {periods.length > 1 && (
                  <th scope="col" className="px-3 py-2 font-medium">
                    Period
                  </th>
                )}
                <th scope="col" className="px-3 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  How far
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Last watched
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((s) => (
                <tr key={`${s.assignmentId}:${s.studentId}`} data-testid="video-student-row">
                  <th scope="row" className="px-3 py-2 text-left font-medium text-slate-900">
                    {s.name}
                  </th>
                  {periods.length > 1 && <td className="px-3 py-2 text-slate-700">{labelFor.get(s.periodId)}</td>}
                  <td className="px-3 py-2 text-slate-700">{VIDEO_STATUS_LABELS[s.status]}</td>
                  <td className="px-3 py-2 text-slate-700 tabular-nums">{video.source === "drive" ? "—" : watchedSoFar(s.furthest, range)}</td>
                  <td className="px-3 py-2 text-slate-700">{s.lastWatchedAt ? <LocalTime value={s.lastWatchedAt} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
