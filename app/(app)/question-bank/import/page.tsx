import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { oldNewTarget, queryParam } from "@/lib/old-links";

// Canvas import is done in a class now (/classes/[id]/skills/import).
export default function OldImportPage({ searchParams }: PageProps<"/question-bank/import">) {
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
  redirect(await oldNewTarget(user.id, "import", courseId, unitId));
}
