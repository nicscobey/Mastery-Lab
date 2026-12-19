// The browser tests run against a production build of the app on this
// machine (e2e/run.mjs), because that is what teachers and students get and
// it is far faster than `next dev`. A few test-only features (the dev pages,
// calendar files instead of Google, a lab's test panel) were tied to
// "not production". They now also work in that one build, and only when ALL
// of these hold:
//
// - STEMWISE_E2E_BUILD=1 (set only by e2e/run.mjs, for the build and its server),
// - the app talks to a Supabase on this machine (127.0.0.1, localhost or ::1),
// - it is not running on Vercel.
//
// The hosted app uses the hosted Supabase and runs on Vercel, so none of this
// can switch on there, even if the variable were set by mistake.

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

export function isLocalTestBuild(env: Record<string, string | undefined> = process.env): boolean {
  if (env.STEMWISE_E2E_BUILD !== "1") return false;
  if (env.VERCEL) return false;
  let host: string;
  try {
    host = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  return LOOPBACK.has(host);
}

/** Development, or the browser tests' own local production build. */
export function testFeaturesAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "production" || isLocalTestBuild(env);
}
