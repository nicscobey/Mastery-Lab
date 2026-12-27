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

/** The database itself stops any one question after 8 seconds, and refuses one it can't start within 10. */
export const READ_LIMIT_MS = 12_000;
/** A function call can also be a change: it gets the time to be answered, so "it didn't save" isn't said too early. */
export const CALL_LIMIT_MS = 20_000;

/**
 * fetch for STEMwise's own server. When the database stalls, a request can wait
 * for minutes, and the page with it. Past the limit it's given up, so the page
 * says it couldn't load and offers to try again. The error is an "abort",
 * which Supabase's library doesn't answer by asking three more times.
 * Files (storage) and signing in are left alone: they have reasons to be slow.
 */
export async function serverFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  { send = supabaseFetch, readMs = READ_LIMIT_MS, callMs = CALL_LIMIT_MS }: { send?: typeof fetch; readMs?: number; callMs?: number } = {},
): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/rest/v1/")) return send(input, init);
  const method = (init?.method ?? "GET").toUpperCase();
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(new DOMException("The database took too long to answer.", "AbortError")), method === "GET" || method === "HEAD" ? readMs : callMs);
  try {
    const response = await send(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit.signal]) : limit.signal });
    // Its rows count too: read them while the clock runs.
    const body = response.body === null ? null : await response.arrayBuffer();
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The same read asked twice while making one page is sent once. React does
 * this for fetch by itself, but not for a request that can be given up, so
 * it's done here. `asked` lives as long as one page; one that failed is
 * forgotten, so it can be asked again.
 */
export async function askedOnce(asked: Map<string, Promise<Response>>, input: RequestInfo | URL, init: RequestInit | undefined, send: typeof fetch = serverFetch): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if ((init?.method ?? "GET").toUpperCase() !== "GET" || init?.signal || !url.includes("/rest/v1/")) return send(input, init);
  const key = JSON.stringify([url, [...new Headers(init?.headers)]]);
  let answer = asked.get(key);
  if (!answer) {
    answer = send(input, init);
    asked.set(key, answer);
    const forget = () => void asked.delete(key);
    answer.then((r) => r.ok || forget(), forget);
  }
  return (await answer).clone();
}
