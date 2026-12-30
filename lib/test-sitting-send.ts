import { BUSY, SIGNED_OUT, TRY_AGAIN } from "@/lib/db-errors";
import type { MyResult } from "@/lib/student-tests";
import type { HeartbeatReply, SaveReply } from "@/lib/test-sitting-actions";

// What the sitting's page sends (app/api/test-sitting). It always answers: a
// lost connection, a server that failed, and one that never replies all come
// back as "didn't get through", so whoever asked can try again. A sign-in that
// has ended comes back as SIGNED_OUT: trying again works once they've signed in.

type Save = { attemptId: string; questionId: string; flagged: boolean; at: string };
export type SittingSave = Save &
  (
    | { do: "choice"; choice: string | null }
    | { do: "choices"; ticks: string[] }
    | { do: "blanks"; fills: string[] }
    | { do: "given"; given: unknown }
    | { do: "number"; typed: string | null; unit: string | null }
  );
export type SittingCall = SittingSave | { do: "submit" | "beat"; attemptId: string } | { do: "kept"; attemptId: string; answers: SittingSave[] };

type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

/** Longer than the database works on anything (8 seconds), so one given up on can't land after the next try. */
export const GIVE_UP_MS = 20_000;
export const NO_ANSWER = "Couldn't reach STEMwise. Check your connection, then try again.";

/** It didn't get through, or the server was too busy; anything else is the server refusing it. */
export const worthRetrying = (error: string) => [NO_ANSWER, TRY_AGAIN, BUSY, SIGNED_OUT].includes(error);

async function send<T>(call: SittingCall, { keepalive = false, fetcher = fetch, giveUpMs = GIVE_UP_MS }: { keepalive?: boolean; fetcher?: typeof fetch; giveUpMs?: number } = {}): Promise<Reply<T>> {
  try {
    const r = await fetcher("/api/test-sitting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(call),
      keepalive,
      // Signed out, the server sends every address to the Sign in page (lib/supabase/proxy.ts).
      redirect: "manual",
      signal: AbortSignal.timeout(giveUpMs),
    });
    if (r.type === "opaqueredirect" || r.status === 401) return { ok: false, error: SIGNED_OUT };
    const reply = r.ok ? ((await r.json()) as Reply<T> | null) : null;
    return typeof reply?.ok === "boolean" ? reply : { ok: false, error: NO_ANSWER };
  } catch {
    return { ok: false, error: NO_ANSWER };
  }
}

export const sendAnswer = (save: SittingSave, options?: Parameters<typeof send>[1]) => send<SaveReply>(save, options);
export const sendSubmit = (attemptId: string, options?: Parameters<typeof send>[1]) => send<MyResult>({ do: "submit", attemptId }, options);
/** A sign of life, answered with the server's clock and deadline. Not kept waiting long unless asked to: another follows. */
export const sendBeat = (attemptId: string, options?: Parameters<typeof send>[1]) => send<HeartbeatReply>({ do: "beat", attemptId }, { giveUpMs: 8000, ...options });

/** Over by now: which of these answers the server has after all (their questions). */
export const sendKept = (attemptId: string, answers: SittingSave[], options?: Parameters<typeof send>[1]) => send<string[]>({ do: "kept", attemptId, answers }, options);

/** How long a reply may take when nothing else can get the student further. */
export const LONGEST_MS = 240_000;
const MORE_AFTER_MS = [20_000, 40_000, 80_000];
/**
 * For what may be asked more than once: on a very slow connection every reply
 * can take longer than one try is given. So a slow one is still listened for
 * while the next is on its way, and the first answer counts. "Didn't get
 * through" only when none is left to wait for.
 */
export function sendPatiently<T>(ask: (options: { giveUpMs: number }) => Promise<Reply<T>>, moreAfterMs: readonly number[] = MORE_AFTER_MS): Promise<Reply<T>> {
  return new Promise((resolve) => {
    let waiting = 0;
    let more: ReturnType<typeof setTimeout> | undefined;
    let answered = false;
    const go = (n: number) => {
      waiting += 1;
      more = setTimeout(() => go(n + 1), moreAfterMs[Math.min(n, moreAfterMs.length - 1)]);
      void ask({ giveUpMs: LONGEST_MS }).then((r) => {
        waiting -= 1;
        if (answered || (!r.ok && r.error === NO_ANSWER && waiting > 0)) return;
        answered = true;
        clearTimeout(more);
        resolve(r);
      });
    };
    go(0);
  });
}
