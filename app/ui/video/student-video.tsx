"use client";

import { useRef, useState, useTransition } from "react";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { useProgressSaver } from "@/app/ui/video/use-progress-saver";
import { VideoPlayer, type PlayerHandle } from "@/app/ui/video/video-player";
import { markVideoWatched } from "@/lib/student-video-actions";
import type { MyVideo } from "@/lib/student-videos";
import { lengthLabel, playRange, VIDEO_STATUS_LABELS, watchButtonLabel, watchLength } from "@/lib/videos";

// The student's video page body (docs/unit-videos-design.md, Student 2–3):
// title, due, status, length, the teacher's note, the rules, "Start
// watching" (or "Keep watching from 4:05"), and the player. Their place
// saves as they go; the header line says whether it's saved.

export function StudentVideo({ video, now }: { video: MyVideo; now: number }) {
  const player = useRef<PlayerHandle>(null);
  const range = playRange(video);
  const saver = useProgressSaver(video.source === "drive" ? null : video.id);
  const [status, setStatus] = useState(video.status);
  const [length, setLength] = useState(watchLength(video));
  const [driveError, setDriveError] = useState<string | null>(null);
  const [marking, startMarking] = useTransition();
  const shownStatus = saver.server?.completed ? "watched" : status;
  const resumeAt = video.positionSeconds ?? range.start;
  const late = video.dueAt !== null && Date.parse(video.dueAt) < now && shownStatus !== "watched";

  return (
    <article className="space-y-5" data-testid="student-video">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-slate-900">{video.title}</h1>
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
          <span data-testid="video-status">{VIDEO_STATUS_LABELS[shownStatus]}</span>
          {lengthLabel(length) && (
            <>
              <span aria-hidden>·</span>
              <span>{lengthLabel(length)}</span>
            </>
          )}
          <span aria-hidden>·</span>
          <span>Not graded</span>
          {video.source !== "drive" && <SaveLine state={saver.state} />}
        </p>
      </header>

      {video.note && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm whitespace-pre-wrap text-slate-800">
          <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">From your teacher</p>
          {video.note}
        </div>
      )}

      {video.source !== "drive" && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Your place saves as you go. Leave any time and come back to pick up where you stopped.</li>
          {video.skipMode === "watched" && <li>You can skip back, and ahead to parts you&rsquo;ve already watched.</li>}
        </ul>
      )}

      {shownStatus === "watched" && (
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
      )}

      {video.source !== "drive" && (
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => {
            const p = player.current;
            if (!p) return;
            if (shownStatus === "watched" && p.time() >= (range.end ?? Infinity) - 1) p.seek(range.start);
            p.play();
          }}
          data-testid="start-watching"
        >
          {watchButtonLabel(shownStatus, resumeAt, range.start)}
        </button>
      )}

      <VideoPlayer
        ref={player}
        video={video}
        initialPosition={resumeAt}
        initialFurthest={video.furthestSeconds ?? range.start}
        limitSkips
        onDuration={(d) => {
          if (video.durationSeconds === null) setLength(watchLength({ ...video, durationSeconds: Math.round(d) }));
        }}
        onTick={saver.onTick}
        onPlayingChange={(playing) => {
          saver.onPlayingChange(playing);
          if (playing && status === "not_started") setStatus("in_progress");
        }}
        onEnded={() => void saver.saveNow()}
      />

      {video.source === "drive" && shownStatus !== "watched" && (
        <div className="space-y-2">
          <button
            type="button"
            className={primaryButtonClass}
            disabled={marking}
            onClick={() =>
              startMarking(async () => {
                setDriveError(null);
                const r = await markVideoWatched(video.id);
                if (r?.error) setDriveError(r.error);
                else setStatus("watched");
              })
            }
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

function SaveLine({ state }: { state: ReturnType<typeof useProgressSaver>["state"] }) {
  const text =
    state === "saving"
      ? "Saving…"
      : state === "saved"
        ? "✓ Your place is saved"
        : state === "retrying"
          ? "Not saved, retrying…"
          : state === "closed"
            ? "This video isn't open for you any more, so your place isn't saving. Go back to Home to see what's due."
            : null;
  if (!text) return null;
  return (
    <span
      role="status"
      className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium ${
        state === "retrying" || state === "closed" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
      }`}
      data-testid="video-save-state"
    >
      {text}
    </span>
  );
}
