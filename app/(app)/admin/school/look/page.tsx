import type { Metadata } from "next";
import { SchoolLookForm } from "@/app/ui/admin/school-look";
import { YourSchoolFrame, requireAdmin } from "@/app/ui/admin-top";
import { getSchoolSettings } from "@/lib/schools-data";

export const metadata: Metadata = { title: "Admin: Name and look" };

/** The school's names, logo and color (docs/many-schools-design.md). */
export default function SchoolLookPage() {
  return (
    <YourSchoolFrame title="Name and look">
      <Look />
    </YourSchoolFrame>
  );
}

async function Look() {
  await requireAdmin();
  const { look, name, shortName } = await getSchoolSettings();
  return <SchoolLookForm look={look} name={name} shortName={shortName} />;
}
