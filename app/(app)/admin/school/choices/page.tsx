import type { Metadata } from "next";
import { SchoolChoicesForm } from "@/app/ui/admin/school-choices";
import { YourSchoolFrame, requireAdmin } from "@/app/ui/admin-top";
import { getSchoolSettings } from "@/lib/schools-data";

export const metadata: Metadata = { title: "Admin: Choices for classes" };

/** What classes start with, and what's the same in all of them (docs/many-schools-design.md). */
export default function SchoolChoicesPage() {
  return (
    <YourSchoolFrame title="Choices for classes">
      <Choices />
    </YourSchoolFrame>
  );
}

async function Choices() {
  await requireAdmin();
  const { choices, canUndo } = await getSchoolSettings();
  return <SchoolChoicesForm key={JSON.stringify(choices)} saved={choices} canUndo={canUndo} />;
}
