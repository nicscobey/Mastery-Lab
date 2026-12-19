"use client";

import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { html5Adapter, UNAVAILABLE, vimeoAdapter, youtubeAdapter, type PlayerAdapter } from "@/app/ui/video/adapters";
import { questionCrossed, questionInTheWay } from "@/lib/video-questions";
import { clampSeek, formatTime, playRange, SPEEDS, type SkipMode, type VideoSource } from "@/lib/videos";

// The unit video player (docs/unit-videos-design.md, Student 3): the
// provider's video with STEMwise's own controls: play/pause, back and forward
// 5 s, a timeline showing the watched part, speed up to the teacher's limit,
// captions and full screen. Keyboard: Space plays or pauses, ← → move 5 s,
// C turns captions on or off. With skipping limited, a seek past the
// furthest point watched stops there and says why. Google Drive plays in
// Drive's own player (it can't be paused or followed).

export type PlayerVideo = {
  title: string;
  source: VideoSource;
  url: string;
  providerId: string | null;
  durationSeconds: number | null;
  startSeconds: number | null;
  endSeconds: number | null;
  captionsOn: boolean;
  maxSpeed: number;
  skipMode: SkipMode;
};

export type PlayerTick = { time: number; playing: boolean; rate: number; furthest: number };

/** A question on the timeline: the player stops there until it's done. */
export type PlayerQuestion = { id: string; at: number; done: boolean };

export type PlayerHandle = {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  time(): number;
};

const TICK_MS = 500;

export const VideoPlayer = forwardRef<
  PlayerHandle,
  {
    video: PlayerVideo;
    /** Where to start (a resumed position). */
    initialPosition?: number;
    /** The furthest point already watched (skipping limited). */
    initialFurthest?: number;
    /** Students: skipping follows the teacher's setting. Teachers: always free. */
    limitSkips: boolean;
    onDuration?: (seconds: number) => void;
    /** Twice a second while the player is loaded. */
    onTick?: (tick: PlayerTick) => void;
    /** Playing started or stopped (pause, end of the video, a blocked seek). */
    onPlayingChange?: (playing: boolean) => void;
    onEnded?: () => void;
    /** Dots on the timeline; with onQuestion, playing stops at each one not done. */
    questions?: PlayerQuestion[];
    /** The player stopped at a question (by playing up to it, or a skip that would pass it). */
    onQuestion?: (id: string) => void;
    /** The video itself couldn't play (not a lost connection): the link may have stopped working. */
    onUnavailable?: () => void;
  }
>(function VideoPlayer(
  { video, initialPosition, initialFurthest, limitSkips, onDuration, onTick, onPlayingChange, onEnded, questions, onQuestion, onUnavailable },
  ref,
) {
  const id = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const adapter = useRef<PlayerAdapter | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(initialPosition ?? video.startSeconds ?? 0);
  const [length, setLength] = useState<number | null>(video.durationSeconds);
  const [rate, setRate] = useState(1);
  const [captions, setCaptions] = useState(video.captionsOn);
  const [captionsKnown, setCaptionsKnown] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const range = playRange({ durationSeconds: length, startSeconds: video.startSeconds, endSeconds: video.endSeconds });
  const mode: SkipMode = limitSkips ? video.skipMode : "free";
  const furthest = useRef(Math.max(initialFurthest ?? range.start, range.start));
  const [furthestShown, setFurthestShown] = useState(furthest.current);
  const lastTime = useRef<number | null>(null);
  const endedAt = useRef<number | null>(null);

  // Latest callbacks without restarting the player.
  const cb = useRef({ onDuration, onTick, onPlayingChange, onEnded, onQuestion, onUnavailable });
  const qs = useRef(questions ?? []);
  useEffect(() => {
    cb.current = { onDuration, onTick, onPlayingChange, onEnded, onQuestion, onUnavailable };
    qs.current = questions ?? [];
  });

  const say = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
  }, []);

  // Start the right player once.
  useEffect(() => {
    if (video.source === "drive") return;
    let gone = false;
    const start = initialPosition ?? video.startSeconds ?? 0;
    const events = {
      onReady: (d: number | null) => {
        if (gone) return;
        if (d) {
          setLength(d);
          cb.current.onDuration?.(d);
        }
        setReady(true);
        // Ready can come before the adapter is stored (a cached file, or
        // YouTube calling back before its promise resolves): seek to their
        // place and set captions on the next turn, once it is.
        window.setTimeout(() => {
          if (gone) return;
          if (start > 0) adapter.current?.seek(start);
          if (!adapter.current?.setCaptions(video.captionsOn)) setCaptionsKnown(false);
        }, 0);
      },
      onPlayingChange: (p: boolean) => {
        if (gone) return;
        setPlaying(p);
        cb.current.onPlayingChange?.(p);
      },
      onEnded: () => {
        if (!gone) cb.current.onEnded?.();
      },
      onError: (message: string) => {
        if (gone) return;
        setFailed(message);
        if (message === UNAVAILABLE) cb.current.onUnavailable?.();
      },
    };
    (async () => {
      try {
        if (video.source === "file") {
          adapter.current = html5Adapter(videoRef.current!, events);
        } else if (video.source === "youtube" && video.providerId) {
          adapter.current = await youtubeAdapter(mountRef.current!, video.providerId, { start, end: video.endSeconds, captionsOn: video.captionsOn }, events);
        } else if (video.source === "vimeo" && video.providerId) {
          adapter.current = await vimeoAdapter(mountRef.current!, video.providerId, { start, captionsOn: video.captionsOn }, events);
        }
        if (gone) adapter.current?.destroy();
      } catch {
        if (!gone) setFailed("The video player couldn't load. Check your connection, then reload the page.");
      }
    })();
    return () => {
      gone = true;
      adapter.current?.destroy();
      adapter.current = null;
    };
    // The player is made once per video; settings changes come in through their own effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.source, video.url, video.providerId]);

  // Twice a second: keep the trim, stop skips past the furthest point, grow
  // the furthest point while playing on, and report.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => {
      const a = adapter.current;
      if (!a) return;
      let t = a.time();
      const isPlaying = a.playing();
      const maxStep = rate * (TICK_MS / 1000) * 2 + 1;
      if (t < range.start - 0.5) {
        a.seek(range.start);
        t = range.start;
      }
      if (range.end !== null && t >= range.end - 0.05 && isPlaying) {
        a.pause();
        if (endedAt.current === null) {
          endedAt.current = range.end;
          cb.current.onEnded?.();
        }
      } else if (range.end !== null && t < range.end - 1) {
        endedAt.current = null;
      }
      const prev = lastTime.current;
      if (mode === "watched" && t > furthest.current + 2 && (prev === null || t - prev > maxStep || t < prev)) {
        // A jump past what they've watched (the provider's own controls, a key in its frame).
        a.seek(furthest.current);
        t = furthest.current;
        say("You can skip ahead to parts you've watched.");
      } else if (isPlaying && prev !== null && t >= prev && t - prev <= maxStep && prev <= furthest.current + 2 && t > furthest.current) {
        furthest.current = t;
      }
      // A question not done yet: stop there and open it.
      if (isPlaying && cb.current.onQuestion) {
        const q = questionCrossed(qs.current, prev, t);
        if (q) {
          a.pause();
          a.seek(q.at);
          t = q.at;
          if (t > furthest.current) furthest.current = t;
          cb.current.onQuestion(q.id);
        }
      }
      lastTime.current = t;
      setTime(t);
      setFurthestShown(furthest.current);
      cb.current.onTick?.({ time: t, playing: isPlaying, rate, furthest: furthest.current });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [ready, rate, range.start, range.end, mode, say]);

  const seekTo = useCallback(
    (target: number) => {
      const a = adapter.current;
      if (!a) return;
      const r = clampSeek(target, furthest.current, mode, range);
      if (r.blocked) say("You can skip ahead to parts you've watched.");
      // Never past a question that isn't done.
      const inWay = cb.current.onQuestion ? questionInTheWay(qs.current, a.time(), r.to) : null;
      if (inWay) {
        a.pause();
        a.seek(inWay.at);
        lastTime.current = inWay.at;
        setTime(inWay.at);
        say("Answer this question to go on.");
        cb.current.onQuestion?.(inWay.id);
        return;
      }
      a.seek(r.to);
      lastTime.current = null;
      setTime(r.to);
    },
    [mode, range, say],
  );

  const toggle = useCallback(() => {
    const a = adapter.current;
    if (!a) return;
    if (a.playing()) a.pause();
    else {
      if (range.end !== null && a.time() >= range.end - 0.5) seekTo(range.start);
      a.play();
    }
  }, [range.end, range.start, seekTo]);

  const switchCaptions = useCallback(() => {
    const next = !captions;
    if (adapter.current?.setCaptions(next)) {
      setCaptions(next);
      say(next ? "Captions on" : "Captions off");
    } else {
      setCaptionsKnown(false);
      say("This video has no captions STEMwise can turn on.");
    }
  }, [captions, say]);

  useImperativeHandle(
    ref,
    () => ({
      play: () => adapter.current?.play(),
      pause: () => adapter.current?.pause(),
      seek: seekTo,
      time: () => adapter.current?.time() ?? time,
    }),
    [seekTo, time],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const typing = target.closest("select, textarea, input:not([type=range])");
    if (typing || e.altKey || e.ctrlKey || e.metaKey) return;
    const onButton = target.tagName === "BUTTON";
    if (e.key === " " && !onButton) {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      seekTo((adapter.current?.time() ?? time) + (e.key === "ArrowLeft" ? -5 : 5));
    } else if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      switchCaptions();
    }
  };

  if (video.source === "drive") {
    return (
      <div className="space-y-2">
        <div className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
          <iframe
            src={video.url}
            title={video.title}
            className="size-full"
            allow="autoplay; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
        <p className="text-sm text-slate-600">This video plays in Google Drive&rsquo;s player, so STEMwise can&rsquo;t save your place in it.</p>
      </div>
    );
  }

  const end = range.end;
  const span = end !== null ? Math.max(1, end - range.start) : null;
  const pct = (s: number) => (span ? Math.min(100, Math.max(0, ((s - range.start) / span) * 100)) : 0);
  const speeds = SPEEDS.filter((s) => s <= video.maxSpeed);

  return (
    <div
      ref={boxRef}
      role="group"
      aria-label={`Video: ${video.title}`}
      aria-describedby={`${id}-keys`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="space-y-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600 [&:fullscreen]:bg-black [&:fullscreen]:p-4"
      data-testid="video-player"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
        {video.source === "file" ? (
          <video
            ref={videoRef}
            src={video.url}
            playsInline
            preload="metadata"
            className="size-full"
            onClick={toggle}
            aria-label={video.title}
            data-testid="video-element"
          />
        ) : (
          <div className="absolute inset-0 [&_iframe]:size-full">
            <div ref={mountRef} />
          </div>
        )}
        {!ready && !failed && <div aria-hidden className="absolute inset-0 animate-pulse bg-slate-200" data-testid="video-skeleton" />}
        {failed && (
          <div role="alert" className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6 text-center text-sm text-slate-800">
            {failed === UNAVAILABLE && !limitSkips ? "This video can't be played. Check the link, or use Replace the video." : failed}
          </div>
        )}
      </div>

      <div className="relative h-3" aria-hidden>
        <div className="absolute inset-0 rounded-full bg-[repeating-linear-gradient(45deg,#e2e8f0_0,#e2e8f0_6px,#f1f5f9_6px,#f1f5f9_12px)]" />
        {mode === "watched" ? (
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand-200" style={{ width: `${pct(furthestShown)}%` }} />
        ) : (
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand-200" style={{ width: `${pct(Math.max(furthestShown, time))}%` }} />
        )}
        <div className="absolute inset-y-0 left-0 rounded-full bg-brand-600" style={{ width: `${pct(time)}%` }} />
        {span !== null &&
          (questions ?? []).map((q) => (
            <span
              key={q.id}
              className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ${
                q.done ? "bg-emerald-600" : "bg-amber-500"
              }`}
              style={{ left: `${pct(q.at)}%` }}
              data-testid="video-question-dot"
              data-done={q.done ? "true" : "false"}
            />
          ))}
      </div>
      <label className="sr-only" htmlFor={`${id}-seek`}>
        Position in the video
      </label>
      <input
        id={`${id}-seek`}
        type="range"
        min={range.start}
        max={end ?? Math.max(time, range.start + 1)}
        step={1}
        value={Math.round(time)}
        disabled={!ready || end === null}
        aria-valuetext={`${formatTime(time - range.start)}${span ? ` of ${formatTime(span)}` : ""}`}
        onChange={(e) => seekTo(Number(e.target.value))}
        className="-mt-4 block h-3 w-full cursor-pointer appearance-none bg-transparent opacity-0 focus-visible:opacity-100"
        data-testid="video-seek"
      />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          onClick={toggle}
          disabled={!ready}
          className="inline-flex h-9 min-w-20 items-center justify-center rounded-lg bg-brand-600 px-3 font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          data-testid="video-play"
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          onClick={() => seekTo(time - 5)}
          disabled={!ready}
          aria-label="Back 5 seconds"
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          −5 s
        </button>
        <button
          type="button"
          onClick={() => seekTo(time + 5)}
          disabled={!ready}
          aria-label="Forward 5 seconds"
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          +5 s
        </button>
        <span className="tabular-nums text-slate-700" data-testid="video-time">
          {formatTime(time - range.start)}
          {span ? ` / ${formatTime(span)}` : ""}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {speeds.length > 1 && (
            <label className="flex items-center gap-1 text-slate-700">
              Speed
              <select
                value={rate}
                onChange={(e) => {
                  const r = Number(e.target.value);
                  setRate(r);
                  adapter.current?.setRate(r);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2"
                data-testid="video-speed"
              >
                {speeds.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </label>
          )}
          {captionsKnown && (
            <button
              type="button"
              aria-pressed={captions}
              onClick={switchCaptions}
              disabled={!ready}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Captions {captions ? "on" : "off"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void boxRef.current?.requestFullscreen?.().catch(() => say("Full screen isn't available here."));
            }}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-700 hover:bg-slate-50"
          >
            Full screen
          </button>
        </span>
      </div>
      <p id={`${id}-keys`} className="text-xs text-slate-500">
        Keys: Space plays or pauses · ← → move 5 seconds · C turns captions on or off.
        {mode === "watched" && limitSkips && " You can skip ahead to parts you've watched."}
      </p>
      <p role="status" aria-live="polite" className="min-h-5 text-sm font-medium text-amber-800" data-testid="video-notice">
        {notice}
      </p>
    </div>
  );
});
