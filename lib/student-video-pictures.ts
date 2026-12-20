import { hasPictures } from "@/lib/question-pictures";
import { videoPicturesFor } from "@/lib/question-pictures-data";
import type { createClient } from "@/lib/supabase/server";
import type { StudentQuestion } from "@/lib/video-questions";

// A student's video questions get their pictures here, on the server, with
// short-lived links (docs/review/video-question-pictures.md). The database
// decides which (RLS): only for a video open to them, and a feedback picture
// only after a wrong try. Only questions whose text points at a picture are
// looked up; a picture that can't be read shows "This picture didn't load".

type Supabase = Awaited<ReturnType<typeof createClient>>;

const pictured = (q: StudentQuestion) =>
  hasPictures(q.prompt) || hasPictures(q.feedback) || q.choices.some((c) => hasPictures(c.body));

/** Fills in each question's pictures (in place). Never throws. */
export async function withVideoPictures(supabase: Supabase, questions: StudentQuestion[]): Promise<void> {
  const ids = questions.filter(pictured).map((q) => q.id);
  if (ids.length === 0) return;
  const byQuestion = await videoPicturesFor(supabase, ids);
  for (const q of questions) if (ids.includes(q.id)) q.pictures = byQuestion[q.id] ?? {};
}
