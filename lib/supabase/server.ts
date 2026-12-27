import { createServerClient } from "@supabase/ssr";
import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { cache } from "react";
import { authCookieFor, SHOW_TEST_STUDENT, TEST_AUTH_COOKIE } from "@/lib/student-view";
import { askedOnce } from "@/lib/supabase/busy";
import { getSupabaseEnv } from "@/lib/supabase/env";

/** What one page has asked so far. Outside a page (saving, /api), React keeps nothing, so every read is a fresh one. */
const perPage = cache(() => new Map<string, Promise<Response>>());
const reading = new AsyncLocalStorage<Map<string, Promise<Response>>>();
const askedByPage = () => reading.getStore() ?? perPage();

/** For an /api answer that only reads: the same read is sent once, as on a page. */
export const asOnePage = <T>(read: () => Promise<T>): Promise<T> => reading.run(new Map(), read);

/**
 * Supabase client for Server Components, Server Functions and Route Handlers.
 *
 * Create a new client for every request — don't store it in a module-level
 * variable. Session refresh happens in proxy.ts; Server Components can't
 * write cookies, so writes from here are ignored in that context.
 *
 * In student view this is the Test student (docs/student-view-design.md).
 * `showTestStudent`: a teacher's page that shows the Test student's work asks
 * for it here, and keeps it out of its own counts; everywhere else the
 * database leaves it out.
 */
export async function createClient(options: { showTestStudent?: boolean } = {}) {
  return clientFor((await cookies()).getAll(), options.showTestStudent);
}

/** The teacher's own sign-in, also while student view is on: only for opening, resetting and leaving it. */
export async function createTeacherClient() {
  return clientFor([]);
}

/** The Test student's sign-in, before student view is on: only for opening it. */
export async function createTestStudentClient() {
  return clientFor("test");
}

async function clientFor(who: { name: string; value: string }[] | "test", showTestStudent = false) {
  const { url, publishableKey } = getSupabaseEnv();
  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    global: { fetch: (input, init) => askedOnce(askedByPage(), input as RequestInfo | URL, init), ...(showTestStudent && { headers: SHOW_TEST_STUDENT }) },
    cookieOptions: who === "test" ? { name: TEST_AUTH_COOKIE } : authCookieFor(who),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // Safe to ignore: proxy.ts refreshes the session on each request.
        }
      },
    },
  });
}
