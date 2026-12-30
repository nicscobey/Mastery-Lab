"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { plainError, type HandInResult } from "@/lib/hand-in/errors";
import { BUCKET, stitchVersion } from "@/lib/hand-in/stitch-run";
import { studentHandInPath } from "@/lib/paths";
import { isSomeoneElses, SOMEONE_ELSE } from "@/lib/whose-page";
import { createClient } from "@/lib/supabase/server";

// A student's own actions on a hand-in (docs/hand-in-grader-calendar-design.md,
// Part 1). The browser uploads each page's files straight to the private
// bucket (its storage rules let a student write only their own draft folder
// for a hand-in that's open to them); these record, arrange and remove the
// draft's pages, hand it in, and stitch the PDF. Every one is an RPC that
// checks the hand-in is open to this student (migration 20270114120000).

const stale: HandInResult = { error: "This page is out of date. Reload it and try again.", retry: false };

const notTheirs: HandInResult = { error: SOMEONE_ELSE, retry: false, someoneElse: true };

function studentError(error: { code?: string; message: string }): HandInResult {
  if (error.code === "42501") return { error: "This hand-in isn't open for you any more. Go back to Home to see what's due.", retry: false };
  return plainError(error);
}

export type NewPage = {
  path: string;
  thumbPath: string | null;
  kind: "image" | "pdf";
  source: "file" | "camera" | "phone";
  width: number | null;
  height: number | null;
  sharpness: number | null;
  brightness: number | null;
  bytes: number;
  /** Made from a Word file: where that is, and its name. */
  original?: { path: string; name: string };
};

const finite = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));

/** A page whose files are uploaded joins the draft (at the end). */
export async function addHandInPage(assignmentId: string, page: NewPage): Promise<HandInResult & { id?: string }> {
  await requireUser();
  if (!isUuid(assignmentId) || !page || typeof page.path !== "string" || (page.thumbPath !== null && typeof page.thumbPath !== "string")) return stale;
  if (!finite(page.width) || !finite(page.height) || !finite(page.sharpness) || !finite(page.brightness) || !Number.isInteger(page.bytes)) return stale;
  if (page.original && (typeof page.original.path !== "string" || typeof page.original.name !== "string")) return stale;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_hand_in_page", {
    p_assignment_id: assignmentId,
    p_page: {
      path: page.path,
      thumb_path: page.thumbPath,
      kind: page.kind,
      source: page.source,
      width: page.width === null ? null : Math.round(page.width),
      height: page.height === null ? null : Math.round(page.height),
      sharpness: page.sharpness,
      brightness: page.brightness,
      bytes: page.bytes,
      original_path: page.original?.path ?? null,
      original_name: page.original?.name ?? null,
    },
  });
  if (error || typeof data !== "string") return error ? studentError(error) : { error: "That page didn't save. Add it again.", retry: true };
  return { ok: true, id: data };
}

/** The draft's order and turns, all at once. */
export async function arrangeHandInPages(assignmentId: string, pages: { id: string; rotation: number }[]): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(assignmentId) || !Array.isArray(pages) || pages.length > 20) return stale;
  if (!pages.every((p) => isUuid(p?.id) && [0, 90, 180, 270].includes(p.rotation))) return stale;
  const supabase = await createClient();
  const { error } = await supabase.rpc("arrange_hand_in_pages", { p_assignment_id: assignmentId, p_pages: pages });
  return error ? studentError(error) : { ok: true };
}

/** Takes a page out of the draft, and deletes its files once nothing uses them. */
export async function removeHandInPage(pageId: string): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(pageId)) return stale;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_hand_in_page", { p_page_id: pageId });
  if (error) return studentError(error);
  const freed = Array.isArray(data) ? (data as string[]) : [];
  if (freed.length) await supabase.storage.from(BUCKET).remove(freed);
  return { ok: true };
}

/** Deletes files the browser uploaded but couldn't add to the draft. */
export async function discardHandInFiles(paths: string[]): Promise<void> {
  const user = await requireUser();
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 4) return;
  const mine = paths.filter((p) => typeof p === "string" && p.startsWith(`${user.id}/`) && p.split("/")[2] === "draft");
  if (mine.length === 0) return;
  const supabase = await createClient();
  await supabase.storage.from(BUCKET).remove(mine);
}

export type HandedIn = HandInResult & { version?: number; late?: boolean; pageCount?: number; handedInAt?: string; stitched?: boolean };

/** "Hand in N pages": the draft becomes a new version, then its PDF is stitched (the student is told it's handed in either way). */
export async function handInWork(assignmentId: string, me: string): Promise<HandedIn> {
  await requireUser();
  if (!isUuid(assignmentId)) return stale;
  // Checks who is signed in before it hands in.
  if (await isSomeoneElses(me)) return notTheirs;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hand_in_work", { p_assignment_id: assignmentId });
  if (error || !data) return error ? studentError(error) : { error: "It didn't hand in. Check your connection and try again.", retry: true };
  const v = data as { version_id: string; version: number; late: boolean; page_count: number; handed_in_at: string };
  // A stitch that fails is tried again (the receipt and the teacher's page
  // ask for it); the version is safely handed in already.
  const outcome = await stitchVersion(supabase, v.version_id).catch(() => "failed" as const);
  revalidatePath(studentHandInPath(assignmentId));
  revalidatePath("/");
  return { ok: true, version: v.version, late: v.late, pageCount: v.page_count, handedInAt: v.handed_in_at, stitched: outcome === "done" };
}

/** Another try at a version's PDF (the receipt or the teacher's page asks when it isn't made yet). */
export async function retryHandInStitch(versionId: string): Promise<{ done: boolean }> {
  await requireUser();
  if (!isUuid(versionId)) return { done: false };
  const supabase = await createClient();
  const outcome = await stitchVersion(supabase, versionId).catch(() => "failed" as const);
  return { done: outcome === "done" };
}

/** "Hand in again": a new draft that starts with the last version's pages. */
export async function startHandInAgain(assignmentId: string, me: string): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(assignmentId)) return stale;
  if (await isSomeoneElses(me)) return notTheirs;
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_hand_in_again", { p_assignment_id: assignmentId });
  if (error) return studentError(error);
  revalidatePath(studentHandInPath(assignmentId));
  return { ok: true };
}

/** What a student gives their own work, row by row. It never changes their grade. */
export async function sendSelfScore(versionId: string, points: (number | null)[]): Promise<HandInResult> {
  await requireUser();
  if (!isUuid(versionId) || !Array.isArray(points) || points.length > 20 || !points.every(finite)) return stale;
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_hand_in_self_score", { p_version_id: versionId, p_points: points });
  return error ? studentError(error) : { ok: true };
}
