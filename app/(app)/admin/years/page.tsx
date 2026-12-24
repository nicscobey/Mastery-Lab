import type { Metadata } from "next";
import { AdminClosingSection } from "@/app/ui/admin-closing";
import { AdminSemestersSection } from "@/app/ui/admin-semesters";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { getAdminGrading } from "@/lib/letters-data";
import { getAdminClosing } from "@/lib/semester-close-data";
import { getAdminTerms } from "@/lib/semester-data";

export const metadata: Metadata = {
  title: "Admin: School years",
};

export default function AdminYearsPage() {
  return (
    <AdminPageFrame tab="years">
      <Years />
    </AdminPageFrame>
  );
}

async function Years() {
  await requireAdmin();
  const [grading, terms, closing] = await Promise.all([getAdminGrading(), getAdminTerms(), getAdminClosing()]);
  return (
    <div className="max-w-4xl space-y-6">
      <AdminClosingSection closing={closing} />
      <AdminSemestersSection terms={terms} classes={grading.classes} />
    </div>
  );
}
