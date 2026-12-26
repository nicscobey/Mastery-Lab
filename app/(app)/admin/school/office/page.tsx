import type { Metadata } from "next";
import { AdminSchoolOffice } from "@/app/ui/admin-school-office";
import { YourSchoolFrame, requireAdmin } from "@/app/ui/admin-top";
import { getOfficeStaff, getSchoolOffice } from "@/lib/observers-data";

export const metadata: Metadata = { title: "Admin: School office" };

/** Who may invite observers, and how people reach the office (docs/observers-design.md). */
export default function SchoolOfficePage() {
  return (
    <YourSchoolFrame title="School office">
      <Office />
    </YourSchoolFrame>
  );
}

async function Office() {
  await requireAdmin();
  const [staff, office] = await Promise.all([getOfficeStaff(), getSchoolOffice()]);
  return (
    <section className="panel max-w-3xl overflow-hidden" aria-label="School office">
      <AdminSchoolOffice staff={staff} office={office} />
    </section>
  );
}
