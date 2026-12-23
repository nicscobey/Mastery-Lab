import { PageFileError } from "@/lib/hand-in/image";
import { createClient } from "@/lib/supabase/client";

/** Uploads with a few tries (a dropped connection shows "Retrying…"). */
export async function upload(path: string, blob: Blob, contentType: string, onRetry: () => void) {
  const bucket = createClient().storage.from("hand-ins");
  for (let attempt = 0; ; attempt++) {
    const { error } = await bucket.upload(path, blob, { contentType, upsert: false });
    if (!error) return;
    // Already there from a try whose answer was lost: that's fine.
    if (/exists|duplicate/i.test(error.message)) return;
    if (attempt >= 4) throw new PageFileError("That page didn't upload. Check your connection, then add it again.");
    onRetry();
    await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
  }
}
