import type { Metadata } from "next";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { Card } from "@/app/ui/card";
import {
  FamilyLinks,
  InviteTeacherForm,
  WaitingInvites,
} from "@/app/ui/admin-teachers";
import { LocalTime } from "@/app/ui/local-time";
import { getAdminPage } from "@/lib/admin";

export const metadata: Metadata = {
  title: "Admin: People",
};

// The school's people (docs/roles-design.md §2). Admins only; others go Home.
// Admins don't see students' work in other teachers' classes.
export default function AdminPage() {
  return (
    <AdminPageFrame tab="people">
      <People />
    </AdminPageFrame>
  );
}

async function People() {
  await requireAdmin();
  const { teachers, waiting, links } = await getAdminPage();
  return (
    <div
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="min-w-0 space-y-6">
        <Card title={`Teachers (${teachers.length})`}>
          {teachers.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-600">
              No teachers yet. Invite one.
            </p>
          ) : (
            <ul
              className="divide-y divide-slate-100"
              data-testid="admin-teachers"
            >
              {teachers.map((t) => (
                <li
                  key={t.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-3 text-sm"
                >
                  <span className="min-w-0 wrap-anywhere">
                    <span className="font-medium text-slate-900">{t.name}</span>
                    {t.email && (
                      <span className="text-slate-500"> · {t.email}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    since <LocalTime value={t.since} monthDay />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card
          title="Observers"
          description="Parents, guardians and tutors who can see a student, read-only. Students add them with an observer code."
        >
          <FamilyLinks links={links} />
        </Card>
      </div>
      <div className="space-y-6">
        <Card title="Invite a teacher">
          <div className="px-5 py-4">
            <InviteTeacherForm />
          </div>
        </Card>
        <Card title="Invitations waiting">
          <WaitingInvites invites={waiting} />
        </Card>
      </div>
    </div>
  );
}
