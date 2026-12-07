import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { oldNewTarget, queryParam } from "@/lib/old-links";

// New practice is made in a class now (/classes/[id]/practice/new).
export default function OldNewReviewPage({ searchParams }: PageProps<"/reviews/new">) {
  return (
    <Suspense fallback={null}>
      {searchParams.then((query) => (
        <Redirect courseId={queryParam(query.class)} unitId={queryParam(query.unit)} />
      ))}
    </Suspense>
  );
}

async function Redirect({ courseId, unitId }: { courseId: string | null; unitId: string | null }): Promise<never> {
  const user = await requireTeacher();
  redirect(await oldNewTarget(user.id, "practice", courseId, unitId));
}
