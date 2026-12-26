import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieFor, testAuthCookies, VIEW_COOKIE, viewFrom } from "@/lib/student-view";
import { supabaseFetch } from "@/lib/supabase/busy";
import { getSupabaseEnv } from "@/lib/supabase/env";

/**
 * Refreshes the Supabase auth session for an incoming request and returns a
 * response carrying any updated auth cookies. Called from the root proxy.ts.
 *
 * It also redirects optimistically: anonymous visitors to /login, signed-in
 * users away from /login and /signup. Real authorization stays next to the
 * data (pages, Server Actions, RLS and the database functions).
 */
export async function updateSession(request: NextRequest) {
  const { url, publishableKey } = getSupabaseEnv();

  let response = NextResponse.next({ request });
  // Student view: the Test student's own sign-in, kept beside the teacher's.
  const view = viewFrom(request.cookies.getAll());

  const supabase = createServerClient(url, publishableKey, {
    global: { fetch: supabaseFetch },
    cookieOptions: authCookieFor(request.cookies.getAll()),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        // Make refreshed cookies visible to the rest of this request...
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        // ...and send them back to the browser.
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        // Cache headers from Supabase so a CDN never caches one user's
        // session cookie and serves it to another.
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value),
        );
      },
    },
  });

  // Don't add logic between createServerClient and getClaims(): getClaims()
  // validates the token and triggers a refresh when it has expired.
  // Never rely on getSession() in server code; its data isn't verified.
  const { data, error } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  // The sign-in service is busy or can't be reached: nobody has signed out.
  const busy = Boolean(error && isAuthRetryableFetchError(error));

  // Student view ended by itself (a long break): back in the teacher's own
  // account, on the page it was opened from. A form or action sent from the
  // old page isn't run as the teacher.
  if (view && !signedIn && !busy) {
    const ended = NextResponse.redirect(new URL(view.back, request.nextUrl), 303);
    for (const name of [VIEW_COOKIE, ...testAuthCookies(request.cookies.getAll())]) ended.cookies.delete(name);
    ended.headers.set("cache-control", "private, no-store");
    return ended;
  }

  // Optimistic routing only. Pages, Server Actions and the database still
  // check the user themselves; this just avoids rendering pages that would
  // immediately bounce.
  const path = request.nextUrl.pathname;
  // /at/<school>: a school's own sign-in page.
  const isAuthPage = path === "/login" || path === "/signup" || path.startsWith("/at/");
  // /api/keep-alive, /api/school-calendar-sync and /api/picture-cleanup: daily Vercel Cron jobs are never signed in.
  const isPublic =
    isAuthPage ||
    path.startsWith("/auth/") ||
    path === "/api/keep-alive" ||
    path === "/api/school-calendar-sync" ||
    path === "/api/picture-cleanup" ||
    path.startsWith("/cal/") ||
    path.startsWith("/school-logo/") ||
    // A phone adding pages to a hand-in, with the code from the computer (no sign-in).
    path === "/h" ||
    // An observer's invitation, and the office's one-time sign-in link (the code or link is the key).
    path === "/join" ||
    path.startsWith("/join/") ||
    path.startsWith("/sign-in-link/") ||
    path.startsWith("/h/");
  // Keep their session and have the page try again, never send them to sign in.
  if (busy && !isPublic) {
    return tryAgainSoon();
  }
  if (!signedIn && !isPublic) {
    return redirectPreservingSession(request, response, "/login");
  }
  if (signedIn && isAuthPage) {
    return redirectPreservingSession(request, response, "/");
  }

  // Return this exact response object (it carries refreshed cookies).
  return response;
}

/** A short wait page that loads the same address again by itself. It sets no cookies. */
function tryAgainSoon() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5"><title>One moment · STEMwise</title></head>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:20vh auto 0;padding:0 1.5rem;color:#0f172a">
<h1 style="font-size:1.5rem">One moment</h1><p>STEMwise is busy. You're still signed in, and this page will try again in a few seconds.</p></body></html>`;
  return new NextResponse(html, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "retry-after": "5" },
  });
}

// A redirect must carry the refreshed auth cookies and Supabase's no-cache
// headers from `response`, or the session can be lost or cached.
function redirectPreservingSession(
  request: NextRequest,
  response: NextResponse,
  pathname: string,
) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = response.headers.get(header);
    if (value) {
      redirect.headers.set(header, value);
    }
  }
  return redirect;
}
