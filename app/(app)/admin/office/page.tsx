import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/app/ui/admin-top";
import { PageSkeleton } from "@/app/ui/page-top";
import { SCHOOL_OFFICE } from "@/lib/paths";

/**
 * The office's old address: it's part of Your school now. Signing in is checked first, so this isn't
 * built ahead of time: a redirect that is sends its address twice, and Safari then finds no page.
 */
export default function AdminOfficePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ToOffice />
    </Suspense>
  );
}

async function ToOffice(): Promise<never> {
  await requireAdmin();
  redirect(SCHOOL_OFFICE);
}
