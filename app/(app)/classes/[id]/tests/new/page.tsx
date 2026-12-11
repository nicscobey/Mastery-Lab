import { redirect } from "next/navigation";
import { Suspense } from "react";
import { classUnitsPath } from "@/lib/paths";

// The old New test page: "+ Add to unit → New assessment here" now makes a
// draft and opens it (docs/one-page-builder-design.md §3), so old links land
// on the class's units.
export default function NewTestPage({ params }: PageProps<"/classes/[id]/tests/new">) {
  return <Suspense fallback={null}>{params.then(({ id }) => <ToUnits courseId={id} />)}</Suspense>;
}

function ToUnits({ courseId }: { courseId: string }): React.ReactNode {
  redirect(classUnitsPath(courseId));
}
