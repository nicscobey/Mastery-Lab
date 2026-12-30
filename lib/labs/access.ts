import { getCurrentUser } from "@/lib/auth";
import { isLocalTestBuild } from "@/lib/test-build";

// Who may use a lab's test tools (docs/lab-attempts-design.md, decision 2).
// The test panel (?dev=1) shows the unknown and jumps to any step, and
// window.__labState holds the attempt record, so neither is for students:
// only development builds (and the browser tests' own local build,
// lib/test-build.ts), and a teacher's Preview (?preview=1, never saved).

export type LabAccess = {
  /** A teacher previewing the lab: nothing is saved. */
  preview: boolean;
  /** The test panel and debug hooks may be turned on (?dev=1). */
  devTools: boolean;
  /**
   * The lab saves attempts: a student's run (docs/lab-attempts-design.md).
   * Teachers and admins also hold the student role, but their runs are
   * previews, never saved.
   */
  saves: boolean;
  /** Who the page was made for (their user id): sent with a start, for the check of who is signed in (lib/whose-page.ts). */
  me: string | null;
};

type SearchParams = Record<string, string | string[] | undefined>;

export async function labAccess(searchParams: Promise<SearchParams>): Promise<LabAccess> {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  const preview = params.preview === "1" && user?.isTeacher === true;
  const staff = user?.isTeacher === true || user?.isAdmin === true;
  return { preview, devTools: process.env.NODE_ENV === "development" || isLocalTestBuild() || preview, saves: user !== null && !staff, me: user?.id ?? null };
}
