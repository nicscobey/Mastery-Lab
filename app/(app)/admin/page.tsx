import type { Metadata } from "next";
import { InviteButton, InvitesLine } from "@/app/ui/admin/invite";
import { PeopleList } from "@/app/ui/admin/people-list";
import { AdminPageFrame, requireAdmin } from "@/app/ui/admin-top";
import { getWaitingInvites } from "@/lib/admin";
import { PEOPLE_KINDS } from "@/lib/admin-people";
import { getPeople } from "@/lib/admin-people-data";

export const metadata: Metadata = {
  title: "Admin: People",
};

// Everyone in the school (docs/admin-pages-design.md). Admins only; others go
// Home. Admins see who is in which class, never students' work or grades.
export default function AdminPeoplePage({ searchParams }: PageProps<"/admin">) {
  return (
    <AdminPageFrame tab="people" actions={<InviteButton />}>
      <People searchParams={searchParams} />
    </AdminPageFrame>
  );
}

const text = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().slice(0, 200) : "");

async function People({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  await requireAdmin();
  const params = await searchParams;
  const search = text(params.q);
  const kind = PEOPLE_KINDS.find((k) => k === params.kind) ?? null;
  // 50 at a time, up to the most the database gives at once: past that, searching is quicker.
  const show = Math.min(200, Math.max(50, Number.parseInt(text(params.show), 10) || 50));
  const [{ people, counts }, invites] = await Promise.all([getPeople({ search, kind, limit: show }), getWaitingInvites()]);
  return (
    <PeopleList people={people} counts={counts} search={search} kind={kind} show={show}>
      <InvitesLine invites={invites} />
    </PeopleList>
  );
}
