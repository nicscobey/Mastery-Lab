// When Supabase's sign-in service says "too many requests" (429).
//
// STEMwise signs people in, and renews their hourly session, from its own
// server, so Supabase can count a whole class as one address. Being busy must
// never refuse a class or sign anyone out, so both wait and try again.

/** How long one sign-in keeps trying before it says so. */
export const SIGN_IN_WAIT_MS = 25_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `attempt` again, after 1 to 3 seconds each time, while `busy` says so.
 * The wait is random so a class doesn't come back all at the same moment.
 */
export async function whileBusy<T>(
  attempt: () => Promise<T>,
  busy: (result: T) => boolean,
  { forMs = SIGN_IN_WAIT_MS, wait = sleep, random = Math.random, now = Date.now } = {},
): Promise<T> {
  const until = now() + forMs;
  for (;;) {
    const result = await attempt();
    const pause = 1000 + random() * 2000;
    if (!busy(result) || now() + pause > until) return result;
    await wait(pause);
  }
}

/**
 * fetch for every Supabase client. Supabase's library ends the session when a
 * renewal is refused with 429, which would send a student to the sign-in page
 * in the middle of their work. Answered as 503 ("not available right now"),
 * the library keeps the session and tries again itself, for up to 30 seconds.
 * Every other answer passes through untouched, so a session that really has
 * ended still ends.
 */
export async function keepSessionFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  { send = fetch, wait = sleep, random = Math.random }: { send?: typeof fetch; wait?: (ms: number) => Promise<void>; random?: () => number } = {},
): Promise<Response> {
  const response = await send(input, init);
  if (response.status !== 429 || !isRenewal(input)) return response;
  await wait(random() * 1000);
  return new Response(await response.text(), { status: 503, headers: { "content-type": "application/json" } });
}

function isRenewal(input: RequestInfo | URL): boolean {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return url.includes("/auth/v1/token?") && url.includes("grant_type=refresh_token");
}

/** The library's fetch takes two arguments only. */
export const supabaseFetch: typeof fetch = (input, init) => keepSessionFetch(input as RequestInfo | URL, init);
