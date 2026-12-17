"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// A student's own actions on a unit video (watching progress itself goes
// through app/api/video-progress so it can be sent as a page closes).

/** Google Drive videos can't be followed: "I've watched it". */
export async function markVideoWatched(periodVideoId: string): Promise<{ error?: string } | undefined> {
  if (!isUuid(periodVideoId)) return { error: "This page is out of date. Reload it and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_video_watched", { p_assignment_id: periodVideoId });
  if (error) {
    return {
      error:
        error.code === "42501"
          ? "This video isn't open for you any more. Go back to Home to see what's due."
          : "Couldn't save that. Check your connection and try again.",
    };
  }
  revalidatePath("/");
  revalidatePath(`/videos/${periodVideoId}`);
  return undefined;
}
