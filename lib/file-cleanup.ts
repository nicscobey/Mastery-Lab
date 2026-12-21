// Cleaning up unused pictures and files (docs/review/picture-cleanup.md;
// migration 20270214120000_mastery_lab_picture_cleanup.sql).
//
// Once a day the cron route (/api/picture-cleanup) asks the database which
// files nothing points at (more than 2 days old), removes them through
// Supabase Storage, and the database logs what's gone for each teacher.
// Only the two buckets named here are ever removed from, whatever the
// database answers.
//
// Pure, apart from runFileCleanup's calls on the client it's given: runs in
// tests (lib/test/file-cleanup.test.ts).

/** The only buckets the cleanup ever removes from. */
export const CLEANUP_BUCKETS = ["question-pictures", "content-files"] as const;
type CleanupBucket = (typeof CLEANUP_BUCKETS)[number];

/** Storage removes this many names a request. */
const REMOVE_BATCH = 100;

/** One day the teacher's files were cleaned up, as my_file_cleanups gives it. */
export type CleanupDay = { day: string; pictures: number; files: number; bytes: number };

export type CleanupResult = { ok: true; claimed: number; removed: number; kept: number; bytes: number } | { ok: false; step: "claim" | "finish" };

/** What the job needs from a Supabase client (anon, with the job key). */
export type CleanupClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  storage: { from: (bucket: string) => { remove: (names: string[]) => PromiseLike<{ data: unknown; error: unknown }> } };
};

const isCleanupBucket = (b: unknown): b is CleanupBucket => typeof b === "string" && (CLEANUP_BUCKETS as readonly string[]).includes(b);

/**
 * One run: claim, remove through Storage, finish. A file Storage refuses or
 * fails to remove stays (and isn't logged). Never throws.
 */
export async function runFileCleanup(client: CleanupClient, key: string, teacherId: string | null = null): Promise<CleanupResult> {
  const claim = await client.rpc("claim_unused_files", { p_key: key, p_teacher_id: teacherId });
  if (claim.error || !Array.isArray(claim.data)) return { ok: false, step: "claim" };
  const rows = claim.data as { bucket_id: unknown; name: unknown }[];
  for (const bucket of CLEANUP_BUCKETS) {
    const names = rows.filter((r) => r.bucket_id === bucket && typeof r.name === "string").map((r) => r.name as string);
    for (let i = 0; i < names.length; i += REMOVE_BATCH) {
      // A failed batch is left for the database to see as still there.
      await Promise.resolve(client.storage.from(bucket).remove(names.slice(i, i + REMOVE_BATCH))).catch(() => null);
    }
  }
  const done = await client.rpc("finish_file_cleanup", { p_key: key });
  if (done.error || !done.data || typeof done.data !== "object") return { ok: false, step: "finish" };
  const d = done.data as { removed?: unknown; kept?: unknown; bytes?: unknown };
  return {
    ok: true,
    claimed: rows.filter((r) => isCleanupBucket(r.bucket_id)).length,
    removed: Number(d.removed ?? 0),
    kept: Number(d.kept ?? 0),
    bytes: Number(d.bytes ?? 0),
  };
}

/** A size in plain words: "1.2 MB", "340 KB", "under 1 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return "under 1 KB";
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const count = (n: number, one: string) => `${n} unused ${one}${n === 1 ? "" : "s"}`;

/** "Removed 3 unused pictures (1.2 MB) on Dec 21." */
export function cleanupText(d: CleanupDay): string {
  const parts = [d.pictures > 0 ? count(d.pictures, "picture") : null, d.files > 0 ? count(d.files, "file") : null].filter(Boolean);
  const what = parts.length ? parts.join(" and ") : "nothing";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? DAY.format(new Date(`${d.day}T00:00:00Z`)) : d.day;
  return `Removed ${what} (${sizeText(d.bytes)}) on ${date}.`;
}

/** my_file_cleanups' answer, checked; null if it isn't one. */
export function parseCleanupDays(data: unknown): CleanupDay[] | null {
  if (!Array.isArray(data)) return null;
  return data
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object" && typeof (d as { day?: unknown }).day === "string")
    .map((d) => ({ day: d.day as string, pictures: Number(d.pictures ?? 0), files: Number(d.files ?? 0), bytes: Number(d.bytes ?? 0) }));
}
