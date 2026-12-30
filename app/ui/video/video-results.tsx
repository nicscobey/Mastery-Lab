"use client";

import { EditorsOnly, useClassRole } from "@/app/ui/class-role";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { DateTimeInput } from "@/app/ui/date-time-input";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { MessageStudents } from "@/app/ui/message-students";
import { useToast } from "@/app/ui/toast";
import { WaiveLate } from "@/app/ui/waive-late";
import { setVideoStudentDue } from "@/lib/video-actions";
import type { TeacherVideo, VideoPeriodRow, VideoStudentRow } from "@/lib/video-data";
import { setVideoStudentExcused, setVideoStudentExtraTries } from "@/lib/video-question-actions";
import { showNumber } from "@/lib/number-answer";
import { plainText } from "@/lib/question-pictures";
import { gradeText } from "@/lib/class-grade";
import { byTime, isScored, scoreText, type TeacherQuestion } from "@/lib/video-questions";
import {
  heatStrip,
  notStartedNearDue,
  numberQuestionResult,
  questionResult,
  reflectionAnswers,
  resultTiles,
  studentTries,
  type VideoAnswer,
} from "@/lib/video-results";
import { formatTime, playRange, VIDEO_STATUS_LABELS, watchedSoFar } from "@/lib/videos";

// The Results tab (docs/unit-videos-design.md, Teacher 5): tiles, what needs
// attention, each question's results, written answers to read, the parts
// students rewatched, and the student table with a period filter. A
// student's row opens their answers, with an extra try, Excuse, their own
// Due and (with a late policy) Waive.

const HEAT = ["bg-slate-100", "bg-amber-100", "bg-amber-200", "bg-amber-400", "bg-amber-600"];

export function ResultsPanel({
  courseId,
  video,
  periods,
  students,
  questions,
  answers,
  watchCounts,
  now,
  teacherEmail,
  notGiven,
}: {
  courseId: string;
  video: TeacherVideo;
  periods: VideoPeriodRow[];
  students: VideoStudentRow[];
  questions: TeacherQuestion[];
  answers: VideoAnswer[];
  watchCounts: number[][];
  now: number;
  teacherEmail: string | null;
  /** Who wasn't given it, by period. */
  notGiven?: Record<string, React.ReactNode>;
}) {
  const [period, setPeriod] = useState("all");
  const [openRow, setOpenRow] = useState<string | null>(null);
  const shown = useMemo(() => (period === "all" ? students : students.filter((s) => s.periodId === period)), [period, students]);
  if (periods.length === 0) {
    return (
      <p className="empty-state px-4 py-6 text-center text-sm" data-testid="video-results-empty">
        Opens once assigned. Assign the video on Periods &amp; dates, and each student&rsquo;s progress shows here.
      </p>
    );
  }
  const list = video.source === "drive" ? [] : byTime(questions);
  const range = playRange(video);
  const labelFor = new Map(periods.map((p) => [p.periodId, p.label]));
  const names = new Map(students.map((s) => [s.studentId, s.name]));
  const shownAssignments = new Set(shown.map((s) => s.assignmentId));
  const shownAnswers = answers.filter((a) => shownAssignments.has(a.assignmentId));
  const tiles = resultTiles(shown, list.length);
  const nearDue = notStartedNearDue(shown, now);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {list.length > 0 ? (
          <dl className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            <Tile label="Finished" value={String(tiles.finished)} testId="video-tile-finished" />
            <Tile label="Started" value={String(tiles.started)} testId="video-tile-started" />
            <Tile label="Not started" value={String(tiles.notStarted)} testId="video-tile-not-started" />
            <Tile label="Average score" value={tiles.averagePct === null ? "—" : `${Math.round(tiles.averagePct)}%`} testId="video-tile-average" />
          </dl>
        ) : (
          <dl className="grid grid-cols-3 gap-3 text-center">
            {(["watched", "in_progress", "not_started"] as const).map((s) => (
              <Tile key={s} label={VIDEO_STATUS_LABELS[s]} value={String(shown.filter((x) => x.status === s).length)} testId={`video-count-${s}`} />
            ))}
          </dl>
        )}
        {periods.length > 1 && (
          <label className="text-sm text-slate-700">
            Period{" "}
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={`${inputClass} mt-0 inline-block w-auto`} data-testid="video-results-period">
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

      {nearDue.length > 0 && <NotStartedNote students={nearDue} title={video.title} teacherEmail={teacherEmail} />}

      {shown.length === 0 ? (
        <p className="text-sm text-slate-600">No students in {period === "all" ? "these periods" : "this period"} yet.</p>
      ) : (
        <>
          {video.source !== "drive" && (
            <section aria-labelledby="video-results-questions" className="space-y-3">
              <h2 id="video-results-questions" className="text-xl font-bold text-slate-900">
                Questions
              </h2>
              {list.length === 0 ? (
                <p className="empty-state p-4 text-sm" data-testid="video-results-no-questions">
                  No questions on this video yet.
                  <EditorsOnly> Add one on Video &amp; questions to see how students answer it here.</EditorsOnly>
                </p>
              ) : (
                <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white" data-testid="video-question-results">
                  {list.map((q, i) => (
                    <QuestionRow key={q.id} q={q} number={i + 1} answers={shownAnswers} names={names} />
                  ))}
                </ol>
              )}
            </section>
          )}

          {video.source !== "drive" && <RewatchStrip watchCounts={watchCounts} range={range} />}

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
                    How far
                  </th>
                  {list.length > 0 && (
                    <>
                      <th scope="col" className="px-3 py-2">
                        Answered
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Score
                      </th>
                    </>
                  )}
                  <th scope="col" className="px-3 py-2">
                    Last watched
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const key = `${s.assignmentId}:${s.studentId}`;
                  const open = openRow === key;
                  return (
                    <Fragment key={key}>
                      <tr data-testid="video-student-row">
                        <th scope="row" className="px-3 py-2 text-left font-medium text-slate-900">
                          <button
                            type="button"
                            className="text-left hover:text-brand-700"
                            aria-expanded={open}
                            onClick={() => setOpenRow(open ? null : key)}
                            data-testid="video-student-open"
                          >
                            {s.name} <span aria-hidden>{open ? "▴" : "▾"}</span>
                          </button>
                        </th>
                        {periods.length > 1 && <td className="px-3 py-2 text-slate-700">{labelFor.get(s.periodId)}</td>}
                        <td className="px-3 py-2 text-slate-700" data-testid="video-student-status">
                          {statusText(s, list.length)}
                        </td>
                        <td className="px-3 py-2 text-slate-700 tabular-nums">{video.source === "drive" ? "—" : watchedSoFar(s.furthest, range)}</td>
                        {list.length > 0 && (
                          <>
                            <td className="px-3 py-2 text-slate-700 tabular-nums" data-testid="video-student-answered">
                              {s.questionsDone} of {list.length}
                            </td>
                            <td className="px-3 py-2 text-slate-700 tabular-nums" data-testid="video-student-score">
                              {s.pointsPossible > 0 && s.questionsDone > 0 ? scoreText(s.pointsEarned, s.pointsPossible) : "—"}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-2 text-slate-700">{s.lastWatchedAt ? <LocalTime value={s.lastWatchedAt} /> : "—"}</td>
                      </tr>
                      {open && (
                        <tr className="row-more">
                          <td colSpan={periods.length > 1 ? 7 : 6} className="bg-slate-50 px-3 py-3">
                            <StudentDetail courseId={courseId} video={video} student={s} questions={list} answers={answers} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {notGiven && periods.filter((p) => period === "all" || p.periodId === period).map((p) => <Fragment key={p.id}>{notGiven[p.id]}</Fragment>)}
    </div>
  );
}

function Tile({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-2">
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="text-xl font-semibold text-slate-900" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/** "Finished", "Excused", "Watching", "Missing"… one word or two per student. */
function statusText(s: VideoStudentRow, questionCount: number): string {
  if (s.excused) return "Excused";
  if (s.gradeStatus === "missing") return "Missing";
  if (questionCount > 0) {
    if (s.finishedAt) return s.gradeStatus === "late" ? "Finished late" : "Finished";
    if (s.questionsDone > 0 || s.status !== "not_started") return "Started";
    return "Not started";
  }
  return VIDEO_STATUS_LABELS[s.status];
}

/** Needs attention: haven't started, due within two days. "Message N" opens an email to them. */
function NotStartedNote({ students, title, teacherEmail }: { students: VideoStudentRow[]; title: string; teacherEmail: string | null }) {
  const names = students.map((s) => s.name).join(", ");
  return (
    <section className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="video-not-started">
      <h2 className="font-semibold">Needs attention</h2>
      <p>
        {students.length} {students.length === 1 ? "student hasn't" : "students haven't"} started, and it&rsquo;s due within 2 days: {names}.
      </p>
      <MessageStudents students={students} subject={title} teacherEmail={teacherEmail} testId="video-not-started-message" />
    </section>
  );
}

function QuestionRow({ q, number, answers, names }: { q: TeacherQuestion; number: number; answers: VideoAnswer[]; names: Map<string, string> }) {
  const head = (
    <p className="text-sm text-slate-900">
      <span className="font-medium tabular-nums">
        {number}. {formatTime(q.at)}
      </span>{" "}
      · {plainText(q.prompt)}
    </p>
  );
  if (q.kind === "reflection") {
    const written = reflectionAnswers(q.id, answers, names);
    return (
      <li className="space-y-1 px-3 py-2" data-testid="video-question-result">
        {head}
        {written.length === 0 ? (
          <p className="text-xs text-slate-500">No written answers yet.</p>
        ) : (
          <details>
            <summary className="cursor-pointer text-xs font-medium text-brand-700" data-testid="video-reflections-open">
              Read {written.length} written {written.length === 1 ? "answer" : "answers"}
            </summary>
            <ul className="mt-2 space-y-2" data-testid="video-reflections">
              {written.map((w) => (
                <li key={w.studentId} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-900">{w.name}:</span> <span className="whitespace-pre-wrap text-slate-800">{w.text}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </li>
    );
  }
  const r = q.kind === "number" ? numberQuestionResult(q, answers) : questionResult(q, answers);
  return (
    <li className="space-y-1 px-3 py-2" data-testid="video-question-result">
      {head}
      <p className="text-xs text-slate-600">
        {r.rightFirstPct === null ? (
          "Nobody has answered yet."
        ) : (
          <>
            <span className="font-semibold text-slate-900" data-testid="video-question-first-try">
              {Math.round(r.rightFirstPct)}% right on the first try
            </span>{" "}
            ({r.tried} {r.tried === 1 ? "student" : "students"})
            {r.commonWrong && (
              <>
                {" "}
                · most common wrong answer: <span className="font-medium text-slate-800" data-testid="video-question-common-wrong">{plainText(r.commonWrong.body)}</span> ({r.commonWrong.count})
              </>
            )}
          </>
        )}
      </p>
    </li>
  );
}

/** "Parts students rewatched": a strip over the part students watch, darker where more rewatched. */
function RewatchStrip({ watchCounts, range }: { watchCounts: number[][]; range: { start: number; end: number | null } }) {
  const strip = heatStrip(watchCounts, range);
  return (
    <section aria-labelledby="video-rewatch-strip" className="space-y-2">
      <h2 id="video-rewatch-strip" className="text-xl font-bold text-slate-900">
        Parts students rewatched
      </h2>
      {strip.most === 0 ? (
        <p className="text-sm text-slate-600" data-testid="video-rewatch-none">
          Nobody has rewatched a part yet.
        </p>
      ) : (
        <>
          <ol className="flex h-6 overflow-hidden rounded-md border border-slate-200" data-testid="video-rewatch-strip">
            {strip.parts.map((p) => (
              <li key={p.from} className={`h-full flex-1 ${HEAT[p.level]}`} title={p.label} aria-label={p.label} />
            ))}
          </ol>
          <p className="flex justify-between text-xs text-slate-500">
            <span>{formatTime(strip.parts[0]?.from ?? 0)}</span>
            <span>Darker: more students rewatched it (most: {strip.most})</span>
            <span>{formatTime(strip.parts.at(-1)?.to ?? 0)}</span>
          </p>
        </>
      )}
    </section>
  );
}

/** One student's answers, with an extra try, Excuse, their own Due and Waive. */
function StudentDetail({
  courseId,
  video,
  student,
  questions,
  answers,
}: {
  courseId: string;
  video: TeacherVideo;
  student: VideoStudentRow;
  questions: TeacherQuestion[];
  answers: VideoAnswer[];
}) {
  const router = useRouter();
  const toast = useToast();
  const { canEdit } = useClassRole();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(student.ownDueAt);
  const run = (fn: () => Promise<{ error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.error) return setError(r.error);
      setError(null);
      toast({ message: r.message ?? "Saved" });
      router.refresh();
    });
  return (
    <div className="space-y-4" data-testid="video-student-detail">
      {questions.length > 0 && (
        <ol className="space-y-2">
          {questions.map((q, i) => {
            const tries = studentTries(answers, student.studentId, student.assignmentId, q.id);
            const key = q.correctIndex === null ? null : q.choices[q.correctIndex]?.id;
            return (
              <li key={q.id} className="rounded-lg bg-white px-3 py-2 text-sm" data-testid="video-student-question">
                <p className="text-slate-900">
                  <span className="font-medium">
                    {i + 1}. {formatTime(q.at)}
                  </span>{" "}
                  · {plainText(q.prompt)}
                </p>
                {tries.length === 0 ? (
                  <p className="text-xs text-slate-500">Not answered yet.</p>
                ) : q.kind === "reflection" ? (
                  <p className="whitespace-pre-wrap text-slate-800">{tries[0].text}</p>
                ) : (
                  <ul className="text-xs text-slate-700">
                    {tries.map((t) => (
                      <li key={t.try}>
                        Try {t.try}:{" "}
                        {q.kind === "number"
                          ? `${t.text ? showNumber(t.text) : "—"}${t.unit ? ` ${t.unit}` : ""}`
                          : plainText(q.choices.find((c) => c.id === t.choiceId)?.body ?? "—")}{" "}
                        {(q.kind === "number" ? t.correctThen : t.choiceId === key) ? <span className="font-medium text-emerald-700">✓ right</span> : <span className="text-amber-800">not right</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {canEdit && questions.some((q) => isScored(q.kind)) && video.triesPerQuestion !== null && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span data-testid="video-student-tries">
              {video.triesPerQuestion + student.extraTries} {video.triesPerQuestion + student.extraTries === 1 ? "try" : "tries"} per question
              {student.extraTries > 0 && ` (${student.extraTries} extra)`}
            </span>
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={pending || student.extraTries >= 10} aria-busy={pending}
              onClick={() => run(() => setVideoStudentExtraTries(courseId, student.assignmentId, student.studentId, student.extraTries + 1))}
              data-testid="video-student-extra-try"
            >
              Give an extra try
            </button>
          </div>
        )}
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={pending} aria-busy={pending}
          onClick={() => run(() => setVideoStudentExcused(courseId, student.assignmentId, student.studentId, !student.ownExcused))}
          data-testid="video-student-excuse"
        >
          {student.ownExcused ? "Stop excusing" : "Excuse"}
        </button>
        {student.policyOn && (student.lateDeduction > 0 || student.lateWaived) && (
          <WaiveLate courseId={courseId} kind="video" itemId={student.assignmentId} studentId={student.studentId} waived={student.lateWaived} />
        )}
      </div>
      {canEdit && (
      <div className="flex flex-wrap items-end gap-2">
        <DateTimeInput label="Their own Due (later than the period's)" value={due} onChange={setDue} testId="video-student-due" />
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={pending || due === student.ownDueAt} aria-busy={pending}
          onClick={() => run(() => setVideoStudentDue(courseId, student.assignmentId, student.studentId, due))}
          data-testid="video-student-due-save"
        >
          Save Due
        </button>
        {student.ownDueAt && (
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={pending} aria-busy={pending}
            onClick={() => {
              setDue(null);
              run(() => setVideoStudentDue(courseId, student.assignmentId, student.studentId, null));
            }}
          >
            Use the period&rsquo;s Due
          </button>
        )}
      </div>
      )}
      {student.lateDeduction > 0 && !student.lateWaived && (
        <p className="text-xs text-slate-600">Late: {gradeText(student.lateDeduction)} off by the class&rsquo;s late policy.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
