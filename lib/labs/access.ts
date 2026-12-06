import { getCurrentUser } from "@/lib/auth";

// Who may use a lab's test tools (docs/lab-attempts-design.md, decision 2).
// The test panel (?dev=1) shows the unknown and jumps to any step, and
// window.__labState holds the attempt record, so neither is for students:
// only development builds, and a teacher's Preview (?preview=1, never saved).

export type LabAccess = {
  /** A teacher previewing the lab: nothing is saved. */
  preview: boolean;
  /** The test panel and debug hooks may be turned on (?dev=1). */
  devTools: boolean;
};

type SearchParams = Record<string, string | string[] | undefined>;

export async function labAccess(searchParams: Promise<SearchParams>): Promise<LabAccess> {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  const preview = params.preview === "1" && user?.isTeacher === true;
  return { preview, devTools: process.env.NODE_ENV === "development" || preview };
}
