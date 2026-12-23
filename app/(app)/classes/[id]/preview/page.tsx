import { redirect } from "next/navigation";
import { Suspense } from "react";
import { classUnitsPath } from "@/lib/paths";

// The old "See as a student" page: student view took its place
// (docs/student-view-design.md). Kept for saved links.
export default function PreviewPage({ params }: PageProps<"/classes/[id]/preview">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ id }) => redirect(classUnitsPath(id)))}
    </Suspense>
  );
}
