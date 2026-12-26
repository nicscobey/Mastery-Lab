import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { SchoolMark } from "@/app/ui/school-mark";
import { AddSchool } from "@/app/ui/staff/add-school";
import { StaffFrame } from "@/app/ui/staff/staff-top";
import { requireStaff } from "@/lib/auth";
import { staffSchoolPath } from "@/lib/paths";
import { count, fileSpace } from "@/lib/schools";
import { adminsText, peopleText, schoolName, schoolNeeds, schoolStatus, spaceUsed, type StaffSchool } from "@/lib/staff";
import { getStaffSchools } from "@/lib/staff-data";

export const metadata: Metadata = { title: "STEMwise staff" };

// Every school (docs/many-schools-design.md §7): who runs it, how much it's
// used, and the space its files take. Never a student's name.
export default function StaffPage() {
  return (
    <StaffFrame tab="schools" actions={<Add />}>
      <Schools />
    </StaffFrame>
  );
}

async function Add() {
  await requireStaff();
  const { schools } = await getStaffSchools();
  return <AddSchool schools={schools.map((s) => ({ id: s.id, name: schoolName(s) }))} />;
}

async function Schools() {
  await requireStaff();
  const { schools, bytes } = await getStaffSchools();
  const notReady = schools.filter((s) => schoolNeeds(s).length > 0);
  const space = spaceUsed(bytes);
  return (
    <div className="space-y-4">
      {notReady.map((s) => (
        <Message key={s.id} kind="warn" title={`${schoolName(s)} isn’t open yet.`}>
          <p>{schoolNeeds(s).join(" ")}</p>
          <Link href={staffSchoolPath(s.id)} className="btn btn-small btn-plain mt-2">
            Finish setting it up
          </Link>
        </Message>
      ))}
      <Card title={count(schools.length, "school")}>
        <table className="site-table w-full border-collapse text-sm max-sm:hidden" data-testid="staff-schools">
          <thead>
            <tr>
              <th scope="col" className="w-[36%] px-3 py-2">School</th>
              <th scope="col" className="w-[20%] px-3 py-2">Admins</th>
              <th scope="col" className="w-[20%] px-3 py-2">People</th>
              <th scope="col" className="w-[12%] px-3 py-2">File space</th>
              <th scope="col" className="w-[12%] px-3 py-2">Last used</th>
            </tr>
          </thead>
          <tbody>
            {schools.map((s) => (
              <tr key={s.id}>
                <th scope="row" className="px-3 py-2 align-top">
                  <SchoolLink s={s} />
                </th>
                <td className="px-3 py-2 align-top wrap-anywhere">{adminsText(s)}</td>
                <td className="px-3 py-2 align-top">{peopleText(s)}</td>
                <td className="px-3 py-2 align-top">{fileSpace(s.bytes)}</td>
                <td className="px-3 py-2 align-top">{s.lastUsed ? <LocalTime value={s.lastUsed} dateOnly /> : "Not yet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="divide-y divide-slate-200 text-sm sm:hidden">
          {schools.map((s) => (
            <li key={s.id} className="px-4 py-3">
              <SchoolLink s={s} />
              <p className="mt-2">{peopleText(s)}</p>
              <p className="text-slate-600 wrap-anywhere">Admins: {adminsText(s)}</p>
              <p className="text-slate-600">
                Files: {fileSpace(s.bytes)} · Last used: {s.lastUsed ? <LocalTime value={s.lastUsed} dateOnly /> : "Not yet"}
              </p>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Space for all schools">
        <div className="px-4 py-3 text-sm" data-testid="staff-space">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="font-semibold">{space.label}</span>
            <span className="text-slate-600">Files, mostly photos of student work</span>
          </div>
          <div role="meter" aria-label="File space used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={space.percent} className="mt-1.5 h-2.5 overflow-hidden rounded-full border border-box bg-white">
            <div className={`h-full ${space.full ? "bg-red-800" : "bg-greenline"}`} style={{ width: `${space.percent}%` }} />
          </div>
          <p className={`mt-2 ${space.full ? "font-semibold text-red-800" : "text-slate-700"}`}>
            {space.full ? "This is almost full. When it is, students can’t hand in photos. The paid plan holds 100 GB." : "This is the free plan. This page warns you at 80%."}
          </p>
        </div>
      </Card>
    </div>
  );
}

function SchoolLink({ s }: { s: StaffSchool }) {
  return (
    <Link href={staffSchoolPath(s.id)} className="flex min-h-11 items-center gap-3">
      <SchoolMark look={s} />
      <span className="min-w-0">
        <span className="block font-semibold wrap-anywhere text-brand-700 underline underline-offset-2">{schoolName(s)}</span>
        <span className="block font-normal text-slate-600">{schoolStatus(s)}</span>
      </span>
    </Link>
  );
}
