import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/env";

/**
 * Refreshes the Supabase auth session for an incoming request and returns a
 * response carrying any updated auth cookies. Called from the root proxy.ts.
 *
 * This only keeps the session fresh. It does not redirect or protect routes;
 * authorization checks belong next to the data they guard.
 */
export async function updateSession(request: NextRequest) {
  const { url, publishableKey } = getSupabaseEnv();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, publishableKey, {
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
  await supabase.auth.getClaims();

  // Return this exact response object. If you ever need a different one
  // (e.g. a redirect), copy over its cookies and cache headers first.
  return response;
}
