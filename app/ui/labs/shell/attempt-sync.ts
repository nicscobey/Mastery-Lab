// The save loop (docs/lab-attempts-design.md §4.2). Saves go to the route
// app/api/labs/attempts/[attemptId]/save one at a time:
//   - every 10 seconds if anything changed (bounds what a crash can lose);
//   - at once when the lab asks (a step change, a reading, New trial, the results sheet);
//   - on leaving (keepalive, so it finishes after the page has gone).
// Each save sends the events after the last saved one; a failed save is
// retried with the same events (the server skips any it already has).
// "elsewhere": another tab has saved since; this one stops and says so.
// "signed-out": their sign-in has ended. It keeps trying, so signing in again
// (sign-in-again.tsx, on the same page) is enough.

export type SyncStatus = "saved" | "saving" | "retrying" | "signed-out" | "elsewhere" | "ended";

/** What a save sends, in any lab: its events (numbered), its results table, the answers so far, and the bench to resume from. */
export type SyncSnapshot = {
  events: readonly { seq: number }[];
  trials: readonly unknown[];
  answers: Readonly<Record<string, unknown>>;
  resume: unknown;
};

export type AttemptSync = ReturnType<typeof createAttemptSync>;

export const SAVE_EVERY_MS = 10_000;
/** A save with no reply by then is tried again: longer than the database works on anything (8 seconds). */
export const GIVE_UP_MS = 20_000;

export function createAttemptSync(options: {
  attemptId: string;
  revision: number;
  lastSeq: number;
  /** The lab as it is now (read when a save starts). */
  read: () => SyncSnapshot;
  onStatus?: (status: SyncStatus) => void;
  fetch?: typeof fetch;
  tabId?: string;
}) {
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const tabId = options.tabId ?? globalThis.crypto.randomUUID();
  let revision = options.revision;
  let lastSeq = options.lastSeq;
  let dirty = false;
  let inFlight: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let status: SyncStatus = "saved";
  const setStatus = (s: SyncStatus) => {
    if (s === status) return;
    status = s;
    options.onStatus?.(s);
  };

  const body = () => {
    const snap = options.read();
    return JSON.stringify({
      revision,
      tabId,
      events: snap.events.filter((e) => e.seq > lastSeq),
      trials: snap.trials,
      answers: snap.answers,
      resume: snap.resume,
    });
  };

  async function once(keepalive: boolean) {
    dirty = false;
    // Trying again: still not saved until a save goes through.
    if (status !== "retrying" && status !== "signed-out") setStatus("saving");
    let response: Response;
    try {
      response = await send(`/api/labs/attempts/${options.attemptId}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body(),
        keepalive,
        // Signed out, the server answers with the Sign in page: seen here, not followed.
        redirect: "manual",
        signal: AbortSignal.timeout(GIVE_UP_MS),
      });
    } catch {
      dirty = true;
      setStatus("retrying");
      return;
    }
    if (response.type === "opaqueredirect" || response.status === 401) {
      dirty = true;
      setStatus("signed-out");
      return;
    }
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { revision?: number; last_event_seq?: number } | null;
      if (data && Number.isInteger(data.revision) && Number.isInteger(data.last_event_seq)) {
        revision = data.revision!;
        lastSeq = data.last_event_seq!;
      }
      setStatus(dirty ? "saving" : "saved");
      return;
    }
    const reason = ((await response.json().catch(() => null)) as { error?: string } | null)?.error;
    if (response.status === 409) {
      stopped = true;
      setStatus(reason === "elsewhere" ? "elsewhere" : "ended");
      return;
    }
    // Refused for another reason (too busy, invalid): keep it, try again later.
    dirty = true;
    setStatus("retrying");
  }

  /** Saves now (or right after the save in progress). */
  function flush(keepalive = false): Promise<void> {
    if (stopped) return Promise.resolve();
    if (inFlight) {
      again = true;
      return inFlight;
    }
    inFlight = (async () => {
      do {
        again = false;
        await once(keepalive);
      } while (again && !stopped);
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  const timer = setInterval(() => {
    if (dirty && !stopped) void flush();
  }, SAVE_EVERY_MS);

  return {
    tabId,
    /** Something changed: saved within 10 seconds. */
    changed() {
      dirty = true;
    },
    /** Saved at once. */
    saveNow: () => {
      dirty = true;
      return flush();
    },
    /** The page is going: a save that outlives it. */
    saveOnLeave: () => (dirty ? flush(true) : Promise.resolve()),
    /** Waits for any save in progress (before handing in). */
    settle: async () => {
      while (inFlight) await inFlight;
    },
    get revision() {
      return revision;
    },
    get lastSeq() {
      return lastSeq;
    },
    get status() {
      return status;
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
