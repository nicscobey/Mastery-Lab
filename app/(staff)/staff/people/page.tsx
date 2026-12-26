import type { Metadata } from "next";
import { AddStaff, StaffList } from "@/app/ui/staff/people";
import { StaffFrame } from "@/app/ui/staff/staff-top";
import { requireStaff } from "@/lib/auth";
import { getStaffPeople } from "@/lib/staff-data";

export const metadata: Metadata = { title: "Staff" };

export default function StaffPeoplePage() {
  return (
    <StaffFrame tab="staff" actions={<AddStaff />}>
      <People />
    </StaffFrame>
  );
}

async function People() {
  await requireStaff();
  return <StaffList people={await getStaffPeople()} />;
}
