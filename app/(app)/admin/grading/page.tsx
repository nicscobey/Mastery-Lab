import type { Metadata } from "next";
import { AdminGradingSection } from "@/app/ui/admin-grading";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { getAdminGrading } from "@/lib/letters-data";
import { getAdminTerms } from "@/lib/semester-data";

export const metadata: Metadata = {
  title: "Admin: Grading",
};

export default function AdminGradingPage() {
  return (
    <AdminPageFrame tab="grading">
      <Grading />
    </AdminPageFrame>
  );
}

async function Grading() {
  await requireAdmin();
  const [grading, terms] = await Promise.all([getAdminGrading(), getAdminTerms()]);
  return (
    <div className="max-w-4xl">
      <AdminGradingSection grading={grading} rules={terms.rules} />
    </div>
  );
}
