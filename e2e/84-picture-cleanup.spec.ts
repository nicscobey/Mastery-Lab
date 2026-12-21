import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { closeTour } from "./helpers";
import { localSupabase } from "./local-supabase.mjs";
import { seedNumberClass, type NumberClass } from "./number-seed";
import { seed } from "./seed-data";

// Cleaning up unused pictures and files (docs/review/picture-cleanup.md),
// end to end with the real Storage: a teacher of their own (so no other
// spec's files are in play) has an unused question picture and an unused
// PDF, both older than 2 days, and a picture a question uses. The daily job
// (/api/picture-cleanup, as Vercel Cron calls it) refuses without the
// secret; with it, Storage removes the two unused files and keeps the used
// one. Class settings shows, beside the storage meter, "Removed 1 unused
// picture and 1 unused file (8 KB) on <today>", also at phone width.

test.describe.configure({ mode: "serial" });

let c: NumberClass;
let teacherId: string;
type Db = { owner: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>; close: () => Promise<void> };
let db: Db;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  c = await seedNumberClass("p84");
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  db = (await Session.open("e2e-picture-cleanup")) as Db;
  [{ id: teacherId }] = (await db.owner("select id from auth.users where email = $1", [c.teacherEmail])) as { id: string }[];
  // This run's job key (e2e/run.mjs gives it to the app as CALENDAR_SYNC_KEY).
  await db.owner(
    "insert into private.calendar_sync_keys (key_hash) values (extensions.digest(convert_to($1, 'UTF8'), 'sha256')) on conflict (key_hash) do nothing",
    [process.env.E2E_JOB_KEY],
  );
});
test.afterAll(async () => {
  await db?.close();
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(seed.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

const today = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" }).format(new Date());

test("1. the daily job removes the unused picture and file through Storage and keeps the used one; the teacher sees it under Storage", async ({ page, request }) => {
  test.setTimeout(90_000);
  const local = localSupabase();
  const sb = createClient(local.apiUrl, local.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await sb.auth.signInWithPassword({ email: c.teacherEmail, password: seed.password });
  expect(signedIn.error).toBeNull();
  const pictures = sb.storage.from("question-pictures");
  const files = sb.storage.from("content-files");

  // Uploaded the way the editors do.
  const unusedPicture = `${teacherId}/${randomUUID()}.webp`;
  const usedId = randomUUID();
  const usedPicture = `${teacherId}/${usedId}.webp`;
  expect((await pictures.upload(unusedPicture, Buffer.alloc(3000, 1), { contentType: "image/webp" })).error).toBeNull();
  expect((await pictures.upload(usedPicture, Buffer.alloc(2000, 2), { contentType: "image/webp" })).error).toBeNull();
  const pdf = Buffer.alloc(5000, 3);
  const sha = createHash("sha256").update(pdf).digest("hex");
  const unusedFile = `${teacherId}/${sha}`;
  expect((await files.upload(unusedFile, pdf, { contentType: "application/pdf" })).error).toBeNull();
  expect((await sb.rpc("register_content_file", { p_sha256: sha, p_name: "Old handout.pdf", p_width: null, p_height: null })).error).toBeNull();
  // A question uses one picture.
  const [{ id: questionId }] = (await db.owner("select id from public.questions where objective_id = $1 limit 1", [c.skillId])) as { id: string }[];
  await db.owner(
    `insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, bytes)
     values ($1, $2, $3, 'prompt', $4, 10, 10, 2000)`,
    [questionId, usedId, teacherId, usedPicture],
  );
  // Three days old.
  await db.owner("update storage.objects set created_at = now() - interval '3 days' where name = any ($1)", [[unusedPicture, usedPicture, unusedFile]]);
  await db.owner("update public.content_files set last_added_at = now() - interval '3 days' where path = $1", [unusedFile]);

  const job = `/api/picture-cleanup?teacher=${teacherId}`;
  expect((await request.get(job)).status()).toBe(401);
  expect((await request.get(job, { headers: { authorization: "Bearer nope" } })).status()).toBe(401);
  expect((await pictures.download(unusedPicture)).error).toBeNull(); // nothing removed yet

  const res = await request.get(job, { headers: { authorization: `Bearer ${process.env.E2E_CRON_SECRET}` } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true, claimed: 2, removed: 2, kept: 0, bytes: 8000 });

  // Gone from Storage itself, not just the table; the used one is still there.
  expect((await pictures.download(unusedPicture)).error).not.toBeNull();
  expect((await files.download(unusedFile)).error).not.toBeNull();
  expect((await pictures.download(usedPicture)).error).toBeNull();
  expect(await db.owner("select 1 from public.content_files where path = $1", [unusedFile])).toEqual([]);

  // Run again: nothing more to do.
  const again = await request.get(job, { headers: { authorization: `Bearer ${process.env.E2E_CRON_SECRET}` } });
  expect(await again.json()).toEqual({ ok: true, claimed: 0, removed: 0, kept: 0, bytes: 0 });

  await signIn(page, c.teacherEmail);
  await page.goto(`/classes/${c.courseId}/settings`);
  await closeTour(page);
  const meter = page.getByTestId("storage-meter").filter({ visible: true });
  await expect(meter.getByTestId("storage-cleanups")).toContainText("removed after 2 days");
  await expect(meter.getByTestId("storage-cleanup")).toHaveText(`Removed 1 unused picture and 1 unused file (8 KB) on ${today}.`);

  // Phone width: the line wraps, nothing runs off the side.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(meter.getByTestId("storage-cleanup")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
