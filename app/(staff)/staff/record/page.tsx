import type { Metadata } from "next";
import { Card } from "@/app/ui/card";
import { RecordList } from "@/app/ui/staff/record-list";
import { StaffFrame } from "@/app/ui/staff/staff-top";
import { requireStaff } from "@/lib/auth";
import { getStaffRecord } from "@/lib/staff-data";

export const metadata: Metadata = { title: "Record" };

export default function StaffRecordPage() {
  return (
    <StaffFrame tab="record">
      <Record />
    </StaffFrame>
  );
}

async function Record() {
  await requireStaff();
  return (
    <Card title="What staff changed">
      <p className="border-b border-itemline px-4 py-2.5 text-sm text-slate-700">Every change staff make, newest first. No one can edit this list.</p>
      <RecordList notes={await getStaffRecord()} />
    </Card>
  );
}
