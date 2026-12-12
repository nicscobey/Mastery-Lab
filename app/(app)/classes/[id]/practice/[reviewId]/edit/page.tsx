import { redirect } from "next/navigation";
import { Suspense } from "react";
import { practicePath } from "@/lib/paths";

// The name and instructions are edited on the practice page now
// (docs/one-page-builder-design.md §3, §12.2): old links open its Settings tab.
export default function EditPracticePage({ params }: PageProps<"/classes/[id]/practice/[reviewId]/edit">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ id, reviewId }) => (
        <Redirect courseId={id} reviewId={reviewId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ courseId, reviewId }: { courseId: string; reviewId: string }): Promise<never> {
  redirect(`${practicePath(courseId, reviewId)}?tab=settings`);
}
