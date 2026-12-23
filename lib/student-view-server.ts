import { cookies } from "next/headers";
import { testAuthCookies, TEST_AUTH_COOKIE, VIEW_COOKIE, viewFrom, type StudentView } from "@/lib/student-view";
import { createTestStudentClient } from "@/lib/supabase/server";

/** Student view, when it's on in this browser. Reads cookies: call it inside <Suspense>. */
export async function getStudentView(): Promise<StudentView | null> {
  return viewFrom((await cookies()).getAll());
}

/** Signs the Test student out here and forgets it (Server Actions only). The page it was opened from, or null if it wasn't on. */
export async function endStudentView(): Promise<string | null> {
  const store = await cookies();
  const view = viewFrom(store.getAll());
  if (testAuthCookies(store.getAll()).length > 0) {
    const supabase = await createTestStudentClient();
    // Even if the sign-in service can't be reached, the cookies below go.
    await supabase.auth.signOut({ scope: "local" }).catch(() => null);
  }
  for (const name of [VIEW_COOKIE, TEST_AUTH_COOKIE, ...testAuthCookies(store.getAll())]) store.delete(name);
  return view?.back ?? null;
}
