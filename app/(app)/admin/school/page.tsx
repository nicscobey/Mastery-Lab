import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { Card } from "@/app/ui/card";
import { Facts } from "@/app/ui/facts";
import { Message } from "@/app/ui/message";
import { SchoolMark } from "@/app/ui/school-mark";
import { getOfficeStaff, getSchoolOffice } from "@/lib/observers-data";
import { SCHOOL_CALENDAR, SCHOOL_CHOICES, SCHOOL_LOOK, SCHOOL_OFFICE } from "@/lib/paths";
import { schoolTimeText } from "@/lib/school-calendar";
import { getSchoolCalendarSummary } from "@/lib/school-calendar-data";
import { CHOICE_NAMES, choiceText, colorName, isFixed, signInPath, usedColor, zoneName, type ClassChoice, type SchoolChoices } from "@/lib/schools";
import { getSchoolSettings } from "@/lib/schools-data";

export const metadata: Metadata = { title: "Admin: Your school" };

/** What's set for everyone at the school, on one page (docs/many-schools-design.md). */
export default function YourSchoolPage() {
  return (
    <AdminPageFrame tab="school">
      <YourSchool />
    </AdminPageFrame>
  );
}

const names = (list: string[]) => (list.length > 0 ? list.join(", ") : null);

async function YourSchool() {
  await requireAdmin();
  const [school, calendar, staff, office] = await Promise.all([getSchoolSettings(), getSchoolCalendarSummary(), getOfficeStaff(), getSchoolOffice()]);
  const { look } = school;
  return (
    <div className="space-y-4 text-sm" data-testid="your-school">
      <p className="text-slate-700">
        What’s set here is for everyone at {school.name || "your school"}. Letter grades and rounding are in{" "}
        <Link href="/admin/grading" className="font-semibold text-brand-700 underline underline-offset-2">
          Grading
        </Link>
        , and semester dates in{" "}
        <Link href="/admin/years" className="font-semibold text-brand-700 underline underline-offset-2">
          School years
        </Link>
        .
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Card title="Name and look" action={<Change href={SCHOOL_LOOK} what="name and look" />}>
            <div className="flex items-center gap-4 border-b border-slate-200 px-4 py-3">
              <SchoolMark look={look} size={56} />
              <div className="min-w-0">
                <p className="text-lg font-bold wrap-anywhere text-navy">{school.name || "No name yet"}</p>
                <p className="text-slate-600">In the menu, on the sign-in page and on printed letters</p>
              </div>
            </div>
            <Facts
              rows={[
                ["Short name", school.shortName || school.name || "None yet"],
                [
                  "Color",
                  <span key="color" className="inline-flex items-center gap-2">
                    <span aria-hidden="true" className="inline-block size-4.5 rounded" style={{ background: usedColor(look.color) }} />
                    {look.color ? (colorName(look.color) ?? look.color.toUpperCase()) : "STEMwise’s navy"}
                  </span>,
                ],
                ["Sign-in page", school.slug ? <Link key="page" href={signInPath(school.slug)} className="underline underline-offset-2">{signInPath(school.slug)}</Link> : "The same as everyone’s"],
              ]}
            />
          </Card>
          <Card title="Calendar and bell schedule" action={<Change href={SCHOOL_CALENDAR} what="calendar and bell schedule" label={calendar ? "Change" : "Set up"} />}>
            {calendar ? (
              <>
                <Facts
                  rows={[
                    ["Calendar", calendar.source === "manual" ? "Marked by hand" : `From the school’s calendar${calendar.syncedAt ? `, checked ${schoolTimeText(calendar.syncedAt, calendar.timeZone)}` : ""}`],
                    ["Kinds of day", names(calendar.kinds) ?? "None yet"],
                    ["Periods", names(calendar.periods) ?? "None yet"],
                    ["Time zone", zoneName(calendar.timeZone)],
                  ]}
                />
                {(calendar.syncError || calendar.noTimes.length > 0) && (
                  <div className="border-t border-slate-200 p-3">
                    <Message kind="warn" title={calendar.syncError ? "The calendar couldn’t be read last time" : `${calendar.noTimes.join(", ")}: no bell times yet`} className="text-sm">
                      <p>{calendar.syncError ?? "Work due “at the start of class” on those days uses the closest kind of day until you set them."}</p>
                    </Message>
                  </div>
                )}
              </>
            ) : (
              <p className="px-4 py-3">Each teacher has their own for now. Set one up here, and every teacher’s classes follow it.</p>
            )}
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="Choices for classes" action={<Change href={SCHOOL_CHOICES} what="choices for classes" />}>
            <Facts
              rows={[
                ...(["late", "comparison", "after_close", "games"] as ClassChoice[]).map((k): [string, string] => [CHOICE_NAMES[k], says(school.choices, k)]),
                ["Observers", school.choices.observers_on ? "On" : "Off"],
                ["Who makes classes", school.choices.teachers_make_classes ? "Admins and teachers" : "Only admins"],
              ]}
            />
          </Card>
          <Card title="School office" action={<Change href={SCHOOL_OFFICE} what="school office" />}>
            <Facts
              rows={[
                ["Phone", office.phone || "None yet"],
                ["Email", office.email || "None yet"],
                ["Office staff", names(staff.map((p) => p.name ?? p.email)) ?? "None yet"],
              ]}
            />
            <p className="border-t border-slate-200 px-4 py-2.5 text-slate-600">Office staff invite observers. They can’t see grades or work.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

const says = (c: SchoolChoices, k: ClassChoice) => `${choiceText(c, k)}, ${isFixed(c, k) ? "the same for every class" : "teachers can change it"}`;

function Change({ href, what, label = "Change" }: { href: string; what: string; label?: string }) {
  return (
    <Link href={href} className="btn btn-small btn-plain" aria-label={`${label} ${what}`}>
      {label}
    </Link>
  );
}
