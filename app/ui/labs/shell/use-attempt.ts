"use client";

import { useEffect, useRef, useState } from "react";
import type { AttemptError, HandIn } from "@/lib/labs/core/attempt-server";
import { createAttemptSync, type AttemptSync, type SyncSnapshot, type SyncStatus } from "./attempt-sync";
import type { SaveNoteKind } from "./save-note";

/**
 * Saving a student's attempt, the same in every lab
 * (docs/lab-attempts-design.md): starting or resuming it on the server,
 * the save loop (attempt-sync.ts) while they work, saving when the page is
 * hidden or closed, and handing in. A teacher's Preview, the test tools, or
 * a server that can't be reached run the lab unsaved, with a note saying
 * so (`note`). `events` are the lab's attempt events: one of `atOnce`'s
 * types saves at once (the moments a student would hate to repeat), any
 * other within 10 seconds.
 */
export function useAttempt({ saves, events, atOnce }: { saves: boolean; events: readonly { type: string }[]; atOnce: ReadonlySet<string> }) {
  const syncRef = useRef<AttemptSync | null>(null);
  const [note, setNote] = useState<SaveNoteKind>(saves ? null : "preview");
  const [status, setStatus] = useState<SyncStatus>("saved");
  const [connecting, setConnecting] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [handInError, setHandInError] = useState<string | null>(null);
  useEffect(() => () => syncRef.current?.stop(), []);

  const seen = useRef(0);
  useEffect(() => {
    const fresh = events.slice(seen.current);
    seen.current = events.length;
    const sync = syncRef.current;
    if (!sync || !fresh.length) return;
    if (fresh.some((e) => atOnce.has(e.type))) void sync.saveNow();
    else sync.changed();
  }, [events, atOnce]);

  useEffect(() => {
    const away = () => {
      if (document.visibilityState === "hidden") void syncRef.current?.saveOnLeave();
    };
    const gone = () => void syncRef.current?.saveOnLeave();
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", gone);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", gone);
    };
  }, []);

  /**
   * The student's attempt from the server (`request`): opened with `onSaved`,
   * or, if it can't be (not a student, no server), run unsaved with `onLocal`.
   */
  const begin = async <Saved>(request: () => Promise<{ attempt: Saved } | AttemptError>, onSaved: (attempt: Saved) => void, onLocal: () => void) => {
    setConnecting(true);
    syncRef.current?.stop();
    syncRef.current = null;
    const r = await request().catch(() => ({ error: "unavailable" as const }));
    if ("error" in r) {
      setNote(r.error === "not_student" ? "preview" : "unsaved");
      onLocal();
    } else {
      setNote(null);
      onSaved(r.attempt);
    }
    setConnecting(false);
  };

  /** Starts saving an attempt the server has opened; `read` is the lab as it is now. */
  const connect = (saved: { attemptId: string; revision: number; lastEventSeq: number }, read: () => SyncSnapshot) => {
    seen.current = 0;
    syncRef.current = createAttemptSync({ attemptId: saved.attemptId, revision: saved.revision, lastSeq: saved.lastEventSeq, read, onStatus: setStatus });
    setStatus("saved");
  };

  /**
   * Hands a saved attempt in: waits for any save in flight, sends what's
   * left (`make`), and returns the server's reply, or null (with
   * `handInError` set) if it didn't go through. Already handed in (the reply
   * to an earlier try was lost): fetches it with `get`.
   */
  const handIn = async <Ok extends object>(
    make: (sync: AttemptSync) => HandIn,
    send: (input: HandIn) => Promise<Ok | AttemptError>,
    get: (attemptId: string) => Promise<Ok | AttemptError>,
  ): Promise<Ok | null> => {
    const sync = syncRef.current;
    if (!sync) return null;
    setScoring(true);
    setHandInError(null);
    await sync.settle();
    const input = make(sync);
    const failed: AttemptError = { error: "unavailable" };
    let r = await send(input).catch(() => failed);
    if ("error" in r && r.error === "ended") r = await get(input.attemptId).catch(() => failed);
    setScoring(false);
    if ("error" in r) {
      setHandInError(
        r.error === "elsewhere" ? "This lab is open in another tab or window, so it can't be handed in here." : "That didn't go through. Check your connection and try again.",
      );
      return null;
    }
    sync.stop();
    syncRef.current = null;
    // The hand-in carried the last of it: everything is saved (a save cut short by it can't leave "Saving…").
    setStatus("saved");
    return r;
  };

  return { syncRef, saving: saves, note, status, connecting, scoring, handInError, setHandInError, begin, connect, handIn };
}
