"use server";

import { requireTeacher } from "@/lib/auth";
import { RELOAD } from "@/lib/db-errors";
import { RICH_TEXT_MAX_LENGTH, sanitizeRichText } from "@/lib/rich-text";
import { testFeaturesAllowed } from "@/lib/test-build";

// For the test-only page app/(app)/dev/rich-text: what saving rich text does
// on the server (sanitize, check the length), without storing anything. A
// value containing "[fail]" fails once per call, so the tests can see
// "Not saved, retrying…" and then "✓ Saved".
let failNext = true;

export async function saveRichTextForTest(html: string): Promise<{ error?: string; retry?: boolean; html?: string }> {
  if (!testFeaturesAllowed() || process.env.STEMWISE_DEV_PAGES !== "1") return { error: "Not available.", retry: false };
  await requireTeacher();
  if (typeof html !== "string") return { error: RELOAD, retry: false };
  const clean = sanitizeRichText(html);
  if (clean.length > RICH_TEXT_MAX_LENGTH) return { error: "This is too long to save.", retry: false };
  if (clean.includes("[fail]")) {
    failNext = !failNext;
    if (!failNext) return { error: "Couldn't save. Check your connection.", retry: true };
  }
  return { html: clean };
}
