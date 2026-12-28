import "server-only";
import { isLocalTestBuild } from "@/lib/test-build";
import { sharingFrom, sharingUrl, type GoogleFile, type Sharing } from "@/lib/notes";

// Can students open a Google file? Asked the way a student who isn't signed in
// would: one request to Google, no redirects followed, nothing read but the
// answer's first line. The address is built from the file's checked id
// (lib/notes.ts), so it can only ever be docs.google.com or drive.google.com.

const WAIT_MS = 6_000;

export async function checkSharing(google: GoogleFile): Promise<Sharing> {
  const url = sharingUrl(google);
  if (!url) return "open";
  // Browser tests never call Google: the made-up id says what it would answer.
  if (isLocalTestBuild()) return /closed/i.test(google.id) ? "closed" : /missing/i.test(google.id) ? "missing" : /silent/i.test(google.id) ? "unknown" : "open";
  try {
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(WAIT_MS), headers: { accept: "text/html" } });
    await res.body?.cancel();
    return sharingFrom(res.status, res.headers.get("location"));
  } catch {
    return "unknown";
  }
}
