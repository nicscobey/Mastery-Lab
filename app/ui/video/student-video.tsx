"use client";

import { TextWithLinks } from "@/app/ui/text-with-links";
import { PageTop } from "@/app/ui/page-top";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { SomeoneElse } from "@/app/ui/someone-else";
import { LocalTime } from "@/app/ui/local-time";
import { StudentQuestionPanel, type AnswerState } from "@/app/ui/video/student-question";
import { useProgressSaver } from "@/app/ui/video/use-progress-saver";
import { VideoPlayer, type PlayerHandle } from "@/app/ui/video/video-player";
import { answerVideoQuestion, markVideoWatched, reportVideoProblem, type AnswerResult } from "@/lib/student-video-actions";
import type { MyVideo } from "@/lib/student-videos";
import {
  byTime,
  pointsText,
  questionEarned,
  questionResultText,
  questionsLabel,
  scoreText,
  type StudentQuestions,
  type VideoAnswerInput,
} from "@/lib/video-questions";
import { shownAnswerText } from "@/lib/number-answer";
import { QuestionText } from "@/app/ui/question-text";
import { formatTime, lengthLabel, playRange, VIDEO_STATUS_LABELS, watchButtonLabel, watchLength } from "@/lib/videos";

// The student's video page body (docs/unit-videos-design.md, Student 2–6):
// title, due, status, length and questions, the teacher's note, the rules,
// "Start watching" (or "Keep watching from 4:05 · 1 of 4 answered"), and
// the player. It stops at each question, which opens beside the video
// (below it on a phone). Their place and answers save as they go; the
// header line says whether they're saved. Finished: a receipt with the
// score and each question, and "Rewatch with answers".

export function StudentVideo({ me, video, questions, now, back, ended = false }: { /** Its class has ended: watch it again, and nothing is saved. */ ended?: boolean; /** Whose page this is. */ me: string; video: MyVideo; questions: StudentQuestions | null; now: number; back?: React.ReactNode }) {
  const player = useRef<PlayerHandle>(null);
  const range = playRange(video);
  const saver = useProgressSaver(ended || video.source === "drive" ? null : video.id, me);
  const [status, setStatus] = useState(video.status);
  const [length, setLength] = useState(watchLength(video));
  const [driveError, setDriveError] = useState<string | null>(null);
  const [marking, startMarking] = useTransition();
  /** "I've watched it" was refused by the check of who is signed in. */
  const [markNotMine, setMarkNotMine] = useState(false);
  const mark = () =>
    startMarking(async () => {
      setDriveError(null);
      const r = await markVideoWatched(video.id, me);
      setMarkNotMine(r?.someoneElse === true);
      if (r?.error) setDriveError(r.someoneElse ? null : r.error);
      else setStatus("watched");
    });
  const [qs, setQs] = useState<StudentQuestions | null>(questions);
  const [openId, setOpenId] = useState<string | null>(null);
  const [answerState, setAnswerState] = useState<AnswerState>("idle");
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [showAnswers, setShowAnswers] = useState(false);
  const router = useRouter();
  // Fresh questions from the server (after a reload of the data) replace ours.
  const [seenQuestions, setSeenQuestions] = useState(questions);
  if (questions !== seenQuestions) {
    setSeenQuestions(questions);
    setQs(questions);
  }
  // An answer that couldn't be sent waits here and is sent again (offline queue).
  const retry = useRef<{ timer: number | null; online: (() => void) | null }>({ timer: null, online: null });
  const reported = useRef(false);
  useEffect(
    () => () => {
      const r = retry.current;
      if (r.timer) window.clearTimeout(r.timer);
      if (r.online) window.removeEventListener("online", r.online);
    },
    [],
  );

  const list = qs ? byTime(qs.questions) : [];
  const hasQuestions = list.length > 0;
  const finished = qs?.finished ?? false;
  const watched = saver.server?.completed || status === "watched";
  const resumeAt = video.positionSeconds ?? range.start;
  const late = video.dueAt !== null && Date.parse(video.dueAt) < now && !video.excused && !(hasQuestions ? finished : watched);
  const open = list.find((q) => q.id === openId) ?? null;
  const answeredCount = list.filter((q) => q.done).length;

  const statusWord = hasQuestions
    ? finished
      ? "Finished"
      : answeredCount > 0 || status !== "not_started"
        ? `In progress · ${answeredCount} of ${list.length} answered`
        : "Not started"
    : VIDEO_STATUS_LABELS[watched ? "watched" : status];

  const startLabel = (() => {
    if (ended) return "Watch";
    const base = watchButtonLabel(hasQuestions ? (finished ? "watched" : status === "watched" ? "in_progress" : status) : watched ? "watched" : status, resumeAt, range.start);
    return hasQuestions && !finished && base.startsWith("Keep") ? `${base} · ${answeredCount} of ${list.length} answered` : base;
  })();

  const answer = async (questionId: string, value: VideoAnswerInput, attempt = 0) => {
    setAnswerError(null);
    setAnswerState(attempt === 0 ? "sending" : "retrying");
    // Their place first, so the server knows they reached the question.
    await saver.flush();
    let r: AnswerResult;
    try {
      r = await answerVideoQuestion(video.id, questionId, value, me);
    } catch {
      r = { ok: false, error: "", retry: true };
    }
    if (!r.ok && r.retry) {
      // Offline or a dropped connection: keep the answer and send it again
      // (sooner when the connection comes back). The button says "Not saved, retrying…".
      setAnswerState("retrying");
      const wait = [2000, 5000, 10000, 20000][Math.min(attempt, 3)];
      let fired = false;
      const again = () => {
        if (fired) return;
        fired = true;
        if (retry.current.timer) window.clearTimeout(retry.current.timer);
        if (retry.current.online) window.removeEventListener("online", retry.current.online);
        retry.current = { timer: null, online: null };
        void answer(questionId, value, attempt + 1);
      };
      retry.current = { timer: window.setTimeout(again, wait), online: again };
      window.addEventListener("online", again);
      return;
    }
    setAnswerState("idle");
    if (!r.ok) {
      if (r.already && attempt > 0) {
        // It was saved before the connection dropped: show it as it is.
        router.refresh();
        return;
      }
      setAnswerError(r.error);
      return;
    }
    const result = r;
    setQs((prev) =>
      prev
        ? {
            ...prev,
            finished: result.finished,
            finishedAt: result.finished ? (prev.finishedAt ?? new Date().toISOString()) : null,
            earned: result.earned,
            possible: result.possible,
            done: result.done,
            total: result.total,
            questions: prev.questions.map((q) => (q.id === questionId ? result.question : q)),
          }
        : prev,
    );
  };

  return (
    <article className="space-y-5" data-testid="student-video">
      <PageTop className="space-y-1">
        {back}
        <h1 className="page-title">{video.title}</h1>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700">
          <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">Video</span>
          {video.dueAt ? (
            <span className={late ? "font-medium text-red-700" : undefined}>
              Due <LocalTime value={video.dueAt} />
              {late && " · past due"}
            </span>
          ) : (
            <span>No due date</span>
          )}
          <span aria-hidden>·</span>
          <span data-testid="video-status">{statusWord}</span>
          {lengthLabel(length) && (
            <>
              <span aria-hidden>·</span>
              <span>{lengthLabel(length)}</span>
            </>
          )}
          {hasQuestions && qs ? (
            <>
              <span aria-hidden>·</span>
              <span data-testid="video-question-count">{questionsLabel(list.length, qs.possible)}</span>
            </>
          ) : (
            <>
              <span aria-hidden>·</span>
              <span>Not graded</span>
            </>
          )}
          {video.source !== "drive" && !ended && <SaveLine state={saver.state} />}
        </p>
      </PageTop>

      {(saver.state === "someone-else" || markNotMine) && (
        <SomeoneElse
          so="nothing you do on this page is being saved"
          then="press Try again"
          mine="page"
          onTryAgain={
            markNotMine
              ? mark
              : () => {
                  setAnswerError(null);
                  void saver.saveNow();
                }
          }
        />
      )}

      {video.problem && !finished && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status" data-testid="video-problem-note">
          This video isn&rsquo;t working right now. Your teacher has been told{video.excused ? "" : " and will fix it or excuse it"}. Answers you&rsquo;ve
          already given are saved.
        </p>
      )}
      {video.excused && !finished && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900" role="status" data-testid="video-excused-note">
          Your teacher excused this video: it won&rsquo;t count toward your grade. You can still watch it.
        </p>
      )}

      {video.note && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm whitespace-pre-wrap text-slate-800">
          <p className="mb-1 text-xs font-semibold text-slate-500">From your teacher</p>
          <TextWithLinks text={video.note} />
        </div>
      )}

      {video.source !== "drive" && !ended && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {hasQuestions && <li>The video pauses for each question.</li>}
          {hasQuestions && <li>Miss one? Rewatch that part and try again.</li>}
          <li>
            {hasQuestions ? "Your place and answers save as you go." : "Your place saves as you go."} Leave any time and come back to pick up
            where you stopped.
          </li>
          {video.skipMode === "watched" && <li>You can skip back, and ahead to parts you&rsquo;ve already watched.</li>}
        </ul>
      )}

      {hasQuestions && finished && qs ? (
        <Receipt
          video={video}
          qs={qs}
          showAnswers={showAnswers}
          onShowAnswers={() => {
            setShowAnswers(true);
            player.current?.seek(range.start);
            player.current?.play();
          }}
        />
      ) : (
        !hasQuestions &&
        watched && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" data-testid="video-watched">
            ✓ You watched this video
            {video.completedAt && (
              <>
                {" "}
                (<LocalTime value={video.completedAt} />)
              </>
            )}
            . You can watch it again any time.
          </p>
        )
      )}

      {video.source !== "drive" && !open && (
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => {
            const p = player.current;
            if (!p) return;
            if ((watched || finished) && p.time() >= (range.end ?? Infinity) - 1) p.seek(range.start);
            p.play();
          }}
          data-testid="start-watching"
        >
          {startLabel}
        </button>
      )}

      <div className={open ? "grid items-start grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]" : undefined}>
        <VideoPlayer
          ref={player}
          video={video}
          initialPosition={resumeAt}
          initialFurthest={video.furthestSeconds ?? range.start}
          limitSkips
          questions={(ended ? list.filter((q) => q.done) : list).map((q) => ({ id: q.id, at: q.at, done: q.done }))}
          onQuestion={hasQuestions ? (id) => setOpenId(id) : undefined}
          onDuration={(d) => {
            if (video.durationSeconds === null) setLength(watchLength({ ...video, durationSeconds: Math.round(d) }));
          }}
          onTick={saver.onTick}
          onPlayingChange={(playing) => {
            saver.onPlayingChange(playing);
            if (playing && status === "not_started") setStatus("in_progress");
            if (playing) setOpenId((id) => (id && list.find((q) => q.id === id)?.done ? null : id));
          }}
          onEnded={() => void saver.saveNow()}
          onUnavailable={() => {
            if (reported.current) return;
            reported.current = true;
            void reportVideoProblem(video.id);
          }}
        />
        {open && (
          <StudentQuestionPanel
            key={open.id}
            question={open}
            number={list.indexOf(open) + 1}
            of={list.length}
            state={answerState}
            error={answerError}
            onAnswer={(value) => void answer(open.id, value)}
            onRewatch={() => {
              setOpenId(null);
              setAnswerError(null);
              player.current?.seek(open.rewatchFrom);
              player.current?.play();
            }}
            onContinue={() => {
              setOpenId(null);
              player.current?.play();
            }}
          />
        )}
      </div>

      {video.source === "drive" && !watched && (
        <div className="space-y-2">
          <button
            type="button"
            className={primaryButtonClass}
            disabled={marking}
            onClick={mark}
            data-testid="mark-watched"
          >
            {marking ? "Saving…" : "I've watched it"}
          </button>
          {driveError && (
            <p role="alert" className="text-sm text-red-700">
              {driveError}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

/** Finished: when, on time or late, the score, each question, and "Rewatch with answers". */
function Receipt({ video, qs, showAnswers, onShowAnswers }: { video: MyVideo; qs: StudentQuestions; showAnswers: boolean; onShowAnswers: () => void }) {
  const list = byTime(qs.questions);
  const onTime = video.dueAt === null || qs.finishedAt === null || Date.parse(qs.finishedAt) <= Date.parse(video.dueAt);
  const counts = qs.possible > 0;
  return (
    <section aria-labelledby="video-receipt" className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950" data-testid="video-receipt">
      <h2 id="video-receipt" className="font-semibold">
        ✓ Finished
        {qs.finishedAt && (
          <>
            {" "}
            <LocalTime value={qs.finishedAt} />
          </>
        )}{" "}
        · {qs.done} of {qs.total} answered{video.dueAt ? (onTime ? " · on time" : " · late") : ""}
      </h2>
      <p data-testid="video-score">
        <span className="font-semibold">{scoreText(qs.earned, qs.possible)}</span>
        {counts && <> · Counts toward {video.categoryName ?? "the grade"}</>}
      </p>
      <ol className="space-y-1">
        {list.map((q, i) => {
          const right = q.choices.find((c) => c.id === q.rightChoiceId);
          return (
            <li key={q.id} className="rounded bg-white/60 px-2 py-1">
              <span className="font-medium">
                {i + 1}. {formatTime(q.at)}
              </span>{" "}
              · {questionResultText(q)}
              {q.kind !== "reflection" && q.graded && <> · {pointsText(questionEarned(q, qs.laterTryCredit))} of {pointsText(q.points)}</>}
              {showAnswers && (
                <div className="mt-1 text-slate-800">
                  <QuestionText text={q.prompt} html={q.promptHtml} pictures={q.pictures} className="whitespace-pre-wrap" />
                  {q.kind === "choice" ? (
                    right ? (
                      <p>
                        Right answer:{" "}
                        <span className="font-medium">
                          <QuestionText as="span" text={right.body} html={right.body_html} pictures={q.pictures} className="whitespace-pre-wrap" label="Picture in the choice" />
                        </span>
                      </p>
                    ) : (
                      <p className="text-slate-600">Your teacher hasn&rsquo;t shared the right answer.</p>
                    )
                  ) : q.kind === "number" ? (
                    q.rightNumber ? (
                      <p>
                        Right answer: <span className="font-medium">{shownAnswerText(q.rightNumber)}</span>
                      </p>
                    ) : (
                      <p className="text-slate-600">Your teacher hasn&rsquo;t shared the right answer.</p>
                    )
                  ) : (
                    <p className="whitespace-pre-wrap">Your answer: {q.tries[0]?.text}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!showAnswers && (qs.rewatchWithAnswers || list.some((q) => q.rightChoiceId || q.rightNumber)) && (
        <button type="button" className={secondaryButtonClass} onClick={onShowAnswers} data-testid="video-show-answers">
          Rewatch with answers
        </button>
      )}
      <p className="text-xs text-emerald-900">Watching again never changes your score.</p>
    </section>
  );
}

function SaveLine({ state }: { state: ReturnType<typeof useProgressSaver>["state"] }) {
  const text =
    state === "saving"
      ? "Saving…"
      : state === "saved"
        ? "✓ Your place is saved"
        : state === "retrying"
          ? "Not saved, retrying…"
          : state === "someone-else"
            ? "Not saving"
          : state === "closed"
            ? "This video isn't open for you any more, so your place isn't saving. Go back to Home to see what's due."
            : null;
  if (!text) return null;
  return (
    <span
      role="status"
      className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium ${
        state === "retrying" || state === "closed" || state === "someone-else" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
      }`}
      data-testid="video-save-state"
    >
      {text}
    </span>
  );
}
