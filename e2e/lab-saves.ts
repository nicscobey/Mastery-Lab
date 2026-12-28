import { expect, type Page } from "@playwright/test";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Shared by the two files about work that can't save: 38-lab-saves (the 3D lab,
// on the Mac) and 85-lab-saves (lessons and quizzes, in the cloud too).

export type LabClass = NumberClass & { lab: string; lesson: string };

async function db<T>(work: (s: { owner: (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>; as: (id: string, sql: string, params: unknown[]) => Promise<Record<string, unknown>[]> }) => Promise<T>): Promise<T> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open("e2e-lab-saves");
  try {
    return await work(s);
  } finally {
    await s.close();
  }
}

/** A class of its own, with the titration lab and the mole ratios lesson assigned; its student signed in. */
export async function start(page: Page, label: string): Promise<LabClass> {
  const c = await seedNumberClass(`lab-saves-${label}`, { quiz: true, graded: true });
  const ids = await db(async (s) => {
    const [{ id: teacher }] = await s.owner("select id from auth.users where email = $1", [c.teacherEmail]);
    const assign = async (what: string) => {
      const [{ id: activity }] = await s.as(String(teacher), "select public.add_lab_activity($1, null, $2) as id", [c.courseId, what]);
      const [{ id }] = await s.as(String(teacher), "select public.create_lab_assignment($1, $2, now() - interval '1 hour', now() + interval '3 days', true) as id", [activity, c.periodId]);
      return String(id);
    };
    return { lab: await assign("titration"), lesson: await assign("lesson-mole-ratios") };
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill(c.studentEmail);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  return { ...c, ...ids };
}

export const attempts = (assignment: string) =>
  db(async (s) => (await s.owner("select status from public.lab_attempts where assignment_id = $1 order by started_at", [assignment])).map((r) => r.status));
export const saveUrl = "**/api/labs/attempts/*/save";
export const box = (page: Page) => page.getByTestId("sign-in-again");

/** Their sign-in is gone, as the sign-in service has it, and the browser has just found out. */
export async function endSignIn(page: Page, c: NumberClass) {
  await db((s) => s.owner("delete from auth.sessions where user_id = (select id from auth.users where email = $1)", [c.studentEmail]));
  await page.context().clearCookies();
}
export async function signInAgain(page: Page) {
  await box(page).getByLabel("Password").fill(seed.password);
  await box(page).getByRole("button", { name: "Sign in" }).click();
  await expect(box(page)).toHaveCount(0);
}
