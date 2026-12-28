import { GIVE_UP_MS } from "./attempt-sync";

const NOBODY = "00000000-0000-0000-0000-000000000000";

/**
 * Something the server was asked for didn't come back: is it because their
 * sign-in has ended? Asks the save address about an attempt that doesn't
 * exist: signed out, the answer is the Sign in page (or 401); signed in, a refusal.
 */
export async function isSignedOut(): Promise<boolean> {
  try {
    const r = await fetch(`/api/labs/attempts/${NOBODY}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: 0, tabId: NOBODY, events: [], trials: [], answers: {}, resume: {} }),
      redirect: "manual",
      signal: AbortSignal.timeout(GIVE_UP_MS),
    });
    return r.type === "opaqueredirect" || r.status === 401;
  } catch {
    return false;
  }
}
