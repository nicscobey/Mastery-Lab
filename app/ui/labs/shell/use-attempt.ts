"use client";

import { useWhosePage } from "@/app/ui/kept-page";
import { useEffect, useRef, useState } from "react";
import { useWho } from "@/app/ui/use-who";
import type { AttemptError, HandIn } from "@/lib/labs/core/attempt-server";
import { createAttemptSync, type AttemptSync, type SyncSnapshot, type SyncStatus } from "./attempt-sync";
import type { SaveNoteKind } from "./save-note";
import { isSignedOut } from "./signed-out";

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
export function useAttempt({ saves, me, events, atOnce }: { saves: boolean; /** Whose page this is. */ me: string | null; events: readonly { type: string }[]; atOnce: ReadonlySet<string> }) {
  const whose = useWhosePage(me);
  const syncRef = useRef<AttemptSync | null>(null);
  const [note, setNote] = useState<SaveNoteKind>(saves ? null : "preview");
  const [status, setStatus] = useState<SyncStatus>("saved");
  // Their sign-in ended: the sign-in box opens once; closed, the note beside the Menu opens it again.
  const [asking, setAsking] = useState(false);
  const who = useWho(saves);
  // Signed out as the lab opened: it waits for the sign-in box, then opens (or, closed, runs unsaved).
  const waiting = useRef<{ again: () => void; local: () => void } | null>(null);
  const onStatus = (s: SyncStatus) => {
    setStatus(s);
    setAsking(s === "signed-out");
  };
  // Refused by the check of who is signed in; `again` tries once more.
  const [notMine, setNotMine] = useState<{ again: () => void } | null>(null);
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

  // Closing or reloading the page with work that hasn't saved: the browser asks first.
  const unsaved = status === "retrying" || status === "signed-out";
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  /**
   * The student's attempt from the server (`request`): opened with `onSaved`,
   * or, if it can't be (not a student, no server), run unsaved with `onLocal`.
   * Refused by the check of who is signed in: neither, and LabSignIn says so.
   */
  const begin = async <Saved>(request: (/** Whose page this is, for the check of who is signed in. */ me: string | null) => Promise<{ attempt: Saved } | AttemptError>, onSaved: (attempt: Saved) => void, onLocal: () => void) => {
    setConnecting(true);
    syncRef.current?.stop();
    syncRef.current = null;
    const failed: AttemptError = { error: "unavailable" };
    // Signed out, an action can come back with nothing at all.
    const r = (await request(whose).catch(() => failed)) ?? failed;
    if ("error" in r) {
      if (r.error === "someone_else") {
        setNotMine({
          again: () => {
            setNotMine(null);
            void begin(request, onSaved, onLocal);
          },
        });
        return;
      }
      if (r.error === "unavailable" && (await isSignedOut())) {
        waiting.current = {
          again: () => void begin(request, onSaved, onLocal),
          local: () => {
            setNote("unsaved");
            onLocal();
            setConnecting(false);
          },
        };
        setAsking(true);
        return;
      }
      setNote(r.error === "not_student" ? "preview" : "unsaved");
      onLocal();
    } else {
      setNote(null);
      onSaved(r.attempt);
      // Reloading this address must come back to this attempt, not start over once more.
      const url = new URL(window.location.href);
      if (url.searchParams.has("new")) {
        url.searchParams.delete("new");
        window.history.replaceState(null, "", `${url.pathname}${url.search}`);
      }
    }
    setConnecting(false);
  };

  /** Starts saving an attempt the server has opened; `read` is the lab as it is now. */
  const connect = (saved: { attemptId: string; revision: number; lastEventSeq: number }, read: () => SyncSnapshot) => {
    seen.current = 0;
    syncRef.current = createAttemptSync({ attemptId: saved.attemptId, revision: saved.revision, lastSeq: saved.lastEventSeq, read, onStatus });
    onStatus("saved");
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
    // Signed out, an action can come back with nothing at all.
    let r = (await send(input).catch(() => failed)) ?? failed;
    if ("error" in r && r.error === "unavailable") {
      // Why not? A save finds out: signed out, or handed in after all with only the reply lost.
      await sync.saveNow();
      if (sync.status === "ended") r = { error: "ended" };
    }
    if ("error" in r && r.error === "ended") r = (await get(input.attemptId).catch(() => failed)) ?? failed;
    setScoring(false);
    if ("error" in r) {
      const out = sync.status === "signed-out";
      setAsking(out);
      setHandInError(
        r.error === "elsewhere"
          ? "This lab is open in another tab or window, so it can't be handed in here."
          : out
            ? "You've been signed out. Sign in, then hand it in again."
            : "That didn't go through. Check your connection and try again.",
      );
      return null;
    }
    sync.stop();
    syncRef.current = null;
    // The hand-in carried the last of it: everything is saved (a save cut short by it can't leave "Saving…").
    setStatus("saved");
    return r;
  };

  /** Signing in again without leaving the lab (LabSignIn, save-note.tsx). */
  const signIn = {
    asking,
    notMine,
    who,
    ask: () => setAsking(true),
    close: () => {
      setAsking(false);
      waiting.current?.local();
      waiting.current = null;
    },
    done: () => {
      setAsking(false);
      waiting.current?.again();
      waiting.current = null;
      void syncRef.current?.saveNow();
    },
  };
  /** Leave lab was pressed: saves what's waiting, so its question can say whether the work is safe. */
  const beforeLeaving = () => void syncRef.current?.saveOnLeave();

  return { signIn, beforeLeaving, syncRef, saving: saves, note, status, connecting, scoring, handInError, setHandInError, begin, connect, handIn };
}
