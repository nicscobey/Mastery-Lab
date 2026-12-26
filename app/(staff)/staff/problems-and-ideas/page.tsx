import type { Metadata } from "next";
import { HelpList } from "@/app/ui/staff/help-list";
import { StaffFrame } from "@/app/ui/staff/staff-top";
import { requireStaff } from "@/lib/auth";
import { getStaffHelp } from "@/lib/staff-data";

export const metadata: Metadata = { title: "Problems and ideas" };

// What schools' admins passed on, without who wrote it.
export default function StaffHelpPage() {
  return (
    <StaffFrame tab="help">
      <Help />
    </StaffFrame>
  );
}

async function Help() {
  await requireStaff();
  return <HelpList notes={await getStaffHelp()} />;
}
