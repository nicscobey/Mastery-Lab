"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useOpenWork } from "@/app/ui/open-work";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { useToast } from "@/app/ui/toast";
import { VideoLinkField, type CheckedVideo } from "@/app/ui/video-link-field";
import { replaceVideo } from "@/lib/video-actions";
import { applyVideoChanges, clearVideoProblem, setVideoExcused, undoVideoChanges } from "@/lib/video-question-actions";
import { pointsText } from "@/lib/canvas-course/report";
import { applyLabel, pendingText } from "@/lib/video-results";

// The video page's notes above the tabs (docs/unit-videos-design.md, V3):
// changes waiting to be applied ("Not applied yet: this changes 3 students'
// scores" · Undo changes · Apply to 3 scores), and a link that stopped
// working (Replace the video · Excuse it · It plays now). Also "Replace the
// video" itself, used here and on the Video & questions tab.

/** "Replace the video": paste a new link; title, settings, periods and progress stay. */
export function ReplaceVideo({
  courseId,
  videoId,
  startOpen = false,
  onDone,
  first = false,
  wantsQuestions = false,
}: {
  courseId: string;
  videoId: string;
  startOpen?: boolean;
  onDone?: () => void;
  /** It has no video yet: this adds one, and there's nothing to go back to. */
  first?: boolean;
  /** Google Drive videos can't have questions, so say so before it's used. */
  wantsQuestions?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const work = useOpenWork();
  const [replacing, setReplacing] = useState(startOpen);
  const [replacement, setReplacement] = useState<CheckedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!replacing) {
    return (
      <button type="button" className={secondaryButtonClass} onClick={() => setReplacing(true)} data-testid="replace-video">
        Replace the video
      </button>
    );
  }
  return (
    <div className="space-y-3">
      <VideoLinkField label={first ? "Video link" : "New video link"} autoFocus={!first} onChecked={setReplacement} />
      {!first && <p className="text-xs text-slate-600">The title, settings, periods, questions and students&rsquo; progress stay. A trim is cleared.</p>}
      {wantsQuestions && replacement?.link.source === "drive" && (
        <p role="status" className="text-sm text-amber-900" data-testid="video-drive-warning">
          Google Drive videos can&rsquo;t have questions. To add questions to this one, put it on YouTube or Vimeo.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryButtonClass}
          disabled={!replacement || pending}
          onClick={() =>
            start(async () => {
              if (!replacement) return;
              setError(null);
              const r = await replaceVideo(courseId, videoId, {
                link: replacement.link,
                thumbnailUrl: replacement.thumbnailUrl,
                durationSeconds: replacement.durationSeconds,
              });
              if (r.error) setError(r.error);
              else {
                setReplacing(false);
                // The new video starts untrimmed.
                work?.put("trim", null);
                work?.touched();
                onDone?.();
                toast({ message: first ? "Video added" : (r.message ?? "Video replaced") });
                router.refresh();
              }
            })
          }
          data-testid="replace-video-use"
        >
          {pending ? (first ? "Adding…" : "Replacing…") : "Use this video"}
        </button>
        {!first && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => {
              setReplacing(false);
              onDone?.();
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

/** A lesson from Canvas Studio: what it still needs, in order, and where to add its video. */
export function VideoNeeded({ courseId, videoId, quiz, points, questions }: { courseId: string; videoId: string; quiz: boolean; points: number | null; questions: number }) {
  return (
    <section aria-labelledby="video-needed" className="space-y-4 rounded-lg border border-amber-200 bg-amber-50 p-5" data-testid="video-needed">
      <div>
        <h2 id="video-needed" className="text-lg font-semibold text-slate-900">
          This lesson needs its video
        </h2>
        <p className="mt-1 text-sm text-slate-700">
          It came from Canvas Studio, which leaves its videos{quiz ? " and their questions" : ""} out of a course export. Students can&rsquo;t see the lesson until you add the video and
          assign it.
        </p>
      </div>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-800">
        <li>In Canvas, open Studio and find the video. Open its More Options menu and choose Download Media.</li>
        <li>Upload it to YouTube (Unlisted works) or Vimeo. If it was a YouTube video to begin with, use its own link.</li>
        <li>Paste the link below.</li>
        {quiz && (
          <li>
            {questions > 0
              ? `Check its ${questions === 1 ? "question pauses" : `${questions} questions pause`} the video in the right place.`
              : `Add its questions where the video should pause.${points ? ` In Canvas it was worth ${pointsText(points)}.` : ""}`}
          </li>
        )}
      </ol>
      <div className="rounded-lg border border-amber-100 bg-white p-4">
        <ReplaceVideo courseId={courseId} videoId={videoId} startOpen first wantsQuestions={quiz} />
      </div>
    </section>
  );
}

/** "Not applied yet": changes to right answers, points or later-try credit after students answered. */
export function PendingChanges({ courseId, videoId, students }: { courseId: string; videoId: string; students: number }) {
  const router = useRouter();
  const toast = useToast();
  const work = useOpenWork();
  const [busy, setBusy] = useState<"undo" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (which: "undo" | "apply") => {
    setBusy(which);
    const r = which === "apply" ? await applyVideoChanges(courseId, videoId) : await undoVideoChanges(courseId, videoId);
    setBusy(null);
    if (r.error) return setError(r.error);
    work?.touched();
    setError(null);
    toast({ message: r.message ?? "Done" });
    router.refresh();
  };
  return (
    <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status" data-testid="video-pending">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <strong className="font-semibold">Not applied yet.</strong> <span data-testid="video-pending-text">{pendingText(students)}</span>
        </span>
        <button type="button" className={secondaryButtonClass} disabled={busy !== null} onClick={() => void run("undo")} data-testid="video-pending-undo">
          {busy === "undo" ? "Undoing…" : "Undo changes"}
        </button>
        <button type="button" className={primaryButtonClass} disabled={busy !== null} onClick={() => void run("apply")} data-testid="video-pending-apply">
          {busy === "apply" ? "Applying…" : applyLabel(students)}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** A student's player couldn't play the video: Replace the video · Excuse it · It plays now. */
export function LinkProblem({ courseId, videoId, since, excused }: { courseId: string; videoId: string; since: string; excused: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<{ error?: string; message?: string }>) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (r.error) return setError(r.error);
    setError(null);
    toast({ message: r.message ?? "Done" });
    router.refresh();
  };
  return (
    <div className="mt-4 space-y-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="status" data-testid="video-problem">
      <p>
        <strong className="font-semibold">This video stopped working.</strong> A student&rsquo;s player couldn&rsquo;t play it on{" "}
        <LocalTime value={since} />. Students see a note that it isn&rsquo;t working right now. Scores already earned stay.
        {excused && " It's excused for everyone who hadn't finished."}
      </p>
      {replacing ? (
        <div className="rounded-lg border border-red-100 bg-white p-3 text-slate-900">
          <ReplaceVideo courseId={courseId} videoId={videoId} startOpen onDone={() => setReplacing(false)} />
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => setReplacing(true)} data-testid="video-problem-replace">
            Replace the video
          </button>
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={busy}
            onClick={() => void act(() => setVideoExcused(courseId, videoId, !excused))}
            data-testid="video-problem-excuse"
          >
            {excused ? "Stop excusing it" : "Excuse it"}
          </button>
          <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void act(() => clearVideoProblem(courseId, videoId))} data-testid="video-problem-clear">
            It plays now
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
