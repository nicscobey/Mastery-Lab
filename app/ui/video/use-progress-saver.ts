"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { WatchTracker, type Segment } from "@/lib/videos";
import type { PlayerTick } from "@/app/ui/video/video-player";

// Saves a student's place in a video as they go (docs/unit-videos-design.md:
// "Progress (position, furthest point, answers) saves as they go; leaving and
// returning resumes at the same second"): every 10 seconds while playing,
// when they pause, and when the page closes. A failed save keeps what was
// watched and tries again; the page shows "Not saved, retrying…" meanwhile.

export type SaveState = "idle" | "saving" | "saved" | "retrying" | "closed" | "someone-else";

const EVERY_MS = 10_000;
const BACKOFF_MS = [2000, 5000, 10_000, 20_000];

export function useProgressSaver(assignmentId: string | null, /** Whose page this is. */ me: string) {
  const tracker = useRef(new WatchTracker());
  const queue = useRef<Segment[]>([]);
  const position = useRef<number | null>(null);
  const dirty = useRef(false);
  const inFlight = useRef(false);
  const failures = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const lastSave = useRef(0);
  const [state, setState] = useState<SaveState>("idle");
  const [server, setServer] = useState<{ furthest: number; completed: boolean } | null>(null);
  // The retry timer calls the latest send through this.
  const again = useRef<() => void>(() => {});
  const current = useRef<Promise<void> | null>(null);

  const send = useCallback(
    async (keepalive = false) => {
      if (!assignmentId || position.current === null) return;
      if (inFlight.current && !keepalive) return;
      queue.current.push(...tracker.current.take());
      if (!dirty.current && queue.current.length === 0) return;
      const segments = queue.current.splice(0, 200);
      const body = JSON.stringify({ me, assignmentId, position: Math.round(position.current * 100) / 100, segments });
      dirty.current = false;
      if (keepalive) {
        try {
          void fetch("/api/video-progress", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true });
        } catch {
          // Closing: nothing more to do.
        }
        return;
      }
      inFlight.current = true;
      setState("saving");
      lastSave.current = Date.now();
      let done = () => {};
      current.current = new Promise<void>((resolve) => (done = resolve));
      try {
        const res = await fetch("/api/video-progress", { method: "POST", headers: { "content-type": "application/json" }, body });
        if (res.status === 403) {
          setState("closed");
          return;
        }
        if (res.status === 409) {
          // Refused by the check of who is signed in. Keep what was watched, for Try again; no trying by itself.
          queue.current.unshift(...segments);
          dirty.current = true;
          failures.current = 1;
          setState("someone-else");
          return;
        }
        if (res.status === 400) {
          // Not something saving again would fix; drop it and carry on.
          failures.current = 0;
          setState("saved");
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { furthest: number; completed: boolean };
        failures.current = 0;
        setServer({ furthest: Number(data.furthest), completed: Boolean(data.completed) });
        setState("saved");
      } catch {
        // Keep what was watched for the next try.
        queue.current.unshift(...segments);
        dirty.current = true;
        const wait = BACKOFF_MS[Math.min(failures.current, BACKOFF_MS.length - 1)];
        failures.current += 1;
        setState("retrying");
        if (retryTimer.current) window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => again.current(), wait);
      } finally {
        inFlight.current = false;
        done();
      }
    },
    [assignmentId, me],
  );
  useEffect(() => {
    again.current = () => void send();
  }, [send]);

  const onTick = useCallback(
    (tick: PlayerTick) => {
      if (!assignmentId) return;
      const moved = position.current === null || Math.abs(tick.time - position.current) >= 0.5;
      tracker.current.tick(tick.time, tick.playing, tick.rate + 1);
      position.current = tick.time;
      if (moved) dirty.current = true;
      if (tick.playing && Date.now() - lastSave.current >= EVERY_MS && failures.current === 0) void send();
    },
    [assignmentId, send],
  );

  const onPlayingChange = useCallback(
    (playing: boolean) => {
      if (!playing) void send();
    },
    [send],
  );

  useEffect(() => {
    if (!assignmentId) return;
    const leave = () => void send(true);
    const hidden = () => {
      if (document.visibilityState === "hidden") void send(true);
    };
    const online = () => {
      if (failures.current > 0) void send();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("online", online);
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
    };
  }, [assignmentId, send]);

  /** Saves where they are now, after any save already on its way (before answering a question). */
  const flush = useCallback(async () => {
    if (inFlight.current && current.current) await current.current;
    dirty.current = true;
    await send();
    return failures.current === 0;
  }, [send]);

  return { state, server, onTick, onPlayingChange, saveNow: () => send(), flush };
}
