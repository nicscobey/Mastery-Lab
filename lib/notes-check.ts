import "server-only";
import { isLocalTestBuild } from "@/lib/test-build";
import { sharingFrom, sharingUrl, videoCheckUrl, videoSharingFrom, VIDEO_TITLE_MAX, type GoogleFile, type Sharing, type VideoRef } from "@/lib/notes";
import { safeFetchText } from "@/lib/safe-fetch";

// Can students open a Google file, or watch a video? Asked the way a student who isn't signed in
// would: one request to Google, no redirects followed, nothing read but the
// answer's first line. The address is built from the file's checked id
// (lib/notes.ts), so it can only ever be docs.google.com or drive.google.com.

const WAIT_MS = 6_000;

// Browser tests never call other sites: the made-up id says what they would answer.
const madeUp = (id: string): Sharing => (/closed/i.test(id) ? "closed" : /missing/i.test(id) ? "missing" : /silent/i.test(id) ? "unknown" : "open");

export async function checkSharing(google: GoogleFile): Promise<Sharing> {
  const url = sharingUrl(google);
  if (!url) return "open";
  if (isLocalTestBuild()) return madeUp(google.id);
  try {
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(WAIT_MS), headers: { accept: "text/html" } });
    await res.body?.cancel();
    return sharingFrom(res.status, res.headers.get("location"));
  } catch {
    return "unknown";
  }
}

/**
 * Can students watch a video, and what's it called? Google Drive is asked as
 * for any file (it doesn't say the name). YouTube, Vimeo and Loom answer about
 * a video without a key; the address is one of theirs, with the checked id.
 */
export async function checkVideo(video: VideoRef): Promise<{ sharing: Sharing; title: string }> {
  const url = videoCheckUrl(video);
  if (!url) return { sharing: await checkSharing({ provider: "drive", id: video.id }), title: "" };
  if (isLocalTestBuild()) return { sharing: madeUp(video.id), title: "A made-up video" };
  const res = await safeFetchText(url, { timeoutMs: WAIT_MS, maxBytes: 256 * 1024 });
  if (!res.ok) return { sharing: "unknown", title: "" };
  let title = "";
  try {
    const t = (JSON.parse(res.text) as { title?: unknown }).title;
    if (typeof t === "string") title = t.replace(/\s+/g, " ").trim().slice(0, VIDEO_TITLE_MAX);
  } catch {
    // No title in it: the teacher types one.
  }
  return { sharing: videoSharingFrom(res.status), title };
}
