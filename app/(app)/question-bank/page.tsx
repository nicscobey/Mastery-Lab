import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { oldListTarget } from "@/lib/old-links";

// The Question Bank list was retired in phase 3: skills live on each class's
// Units tab (docs/redesign-phase-3-plan.md §3).
export default function OldQuestionBankPage() {
  return (
    <Suspense fallback={null}>
      <Redirect />
    </Suspense>
  );
}

async function Redirect(): Promise<never> {
  const user = await requireTeacher();
  redirect(await oldListTarget(user.id, "skills"));
}
