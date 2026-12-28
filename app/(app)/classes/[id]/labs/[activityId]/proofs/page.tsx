import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireClassTeacher } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { getActivityLabId } from "@/lib/class-labs";
import { reportHref } from "@/lib/labs/registry";
import { labActivityPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// "Read" in Needs grading, and "Read the proofs" on a lab's page: straight to
// the proof that has waited longest (?period=, in that period). With none
// left, the lab's page. It shows nothing itself.
export default function ProofsPage({ params, searchParams }: PageProps<"/classes/[id]/labs/[activityId]/proofs">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, activityId }, query]) => (
          <First courseId={id} activityId={activityId} periodId={typeof query.period === "string" ? query.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function First({ courseId, activityId, periodId }: { courseId: string; activityId: string; periodId: string | null }): Promise<React.ReactNode> {
  await requireClassTeacher(courseId, "see");
  const lab = labActivityPath(courseId, activityId, periodId);
  if (!isUuid(activityId)) redirect(lab);
  const supabase = await createClient();
  const [{ data }, labId] = await Promise.all([supabase.rpc("proofs_to_read", { p_activity_id: activityId }), getActivityLabId(activityId)]);
  const first = ((data ?? []) as { attempt_id: string; class_id: string }[]).find((r) => !periodId || r.class_id === periodId);
  redirect(first && labId ? reportHref(labId, first.attempt_id) : lab);
}
